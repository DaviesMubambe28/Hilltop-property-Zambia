import { requireSupabase } from './supabase';
import type { VerifiedAccountSession } from './services/auth';
import { safeText } from './validation';
import { searchParamsFromFilters } from './search';
import type { SearchFilters } from './types';
import { validatePrivateDocument } from './ecosystem';
import { reportAccountFailure } from './account-access';
import { requirePersisted } from './services/mutation-result';
import { createAccountActionGate, requireAccountRecordId } from './account-actions';

const client = requireSupabase();
const feedback = document.querySelector('#account-feedback');
let mountedSignal: AbortSignal | undefined;

function requireAccountMutationRecord(
  result: { data: unknown; error: unknown },
  message: string
): Record<string, unknown> {
  const row = requirePersisted<unknown>(result, message);

  if (
    typeof row !== 'object' ||
    row === null ||
    Array.isArray(row)
  ) {
    throw new Error(message);
  }

  return row as Record<string, unknown>;
}

const sectionLoaders = new Map<string, () => Promise<void>>();
const loadingSections = new Set<string>();
const actionGate = createAccountActionGate();

async function loadAccountSection(signal: AbortSignal, targetId: string, load: () => Promise<void>): Promise<boolean> {
  if (signal.aborted || loadingSections.has(targetId)) return false;
  const target = document.getElementById(targetId);
  if (!target) return false;
  sectionLoaders.set(targetId, load);
  loadingSections.add(targetId);
  target.setAttribute('aria-busy', 'true');
  try {
    await load();
    return !signal.aborted;
  } catch (error) {
    if (signal.aborted) return false;
    target.replaceChildren();
    const message = document.createElement('p');
    message.className = 'account-section-error';
    message.setAttribute('role', 'status');
    message.textContent = 'This section is temporarily unavailable.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'button button-dark';
    retry.textContent = 'Retry';
    retry.addEventListener('click', async () => {
      retry.disabled = true;
      await loadAccountSection(signal, targetId, load);
      if (!signal.aborted && retry.isConnected) retry.disabled = false;
    }, { signal });
    target.append(message, retry);
    reportAccountFailure('account-initialize', error);
    return false;
  } finally {
    loadingSections.delete(targetId);
    if (!signal.aborted) target.removeAttribute('aria-busy');
  }
}

async function refreshAccountSection(signal: AbortSignal, targetId: string): Promise<boolean> {
  const load = sectionLoaders.get(targetId);
  return load ? loadAccountSection(signal, targetId, load) : false;
}

async function runAccountAction(
  signal: AbortSignal,
  target: HTMLFormElement | HTMLButtonElement,
  action: () => Promise<void>,
): Promise<void> {
  const release = actionGate.acquire(signal);
  if (!release) return;
  const controls = target instanceof HTMLFormElement
    ? Array.from(target.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input, button, select, textarea'))
    : [target];
  const enabled = controls.filter(control => !control.disabled);
  enabled.forEach(control => control.disabled = true);
  target.setAttribute('aria-busy', 'true');
  setFeedback('Saving your changes...');
  try {
    await action();
  } catch (error) {
    if (!signal.aborted) {
      reportAccountFailure('account-initialize', error);
      setFeedback('This action could not be confirmed. Check your account before retrying.', true);
    }
  } finally {
    release();
    if (!signal.aborted && target.isConnected) {
      enabled.forEach(control => control.disabled = false);
      target.removeAttribute('aria-busy');
    }
  }
}

function setFeedback(message: string, error = false) {
  if (!feedback) return;
  feedback.textContent = message;
  feedback.setAttribute('data-error', String(error));
}

type CustomerViewing = {
  id: string;
  property_reference: string | null;
  property_title: string | null;
  mode: string;
  status: string;
  preferred_start: string;
  proposed_start: string | null;
  duration_minutes: number;
  updated_at: string;
  status_history: Array<{
    old_status: string | null;
    new_status: string;
    created_at: string;
  }>;
};

let viewingActionPending = false;

const viewingStatusLabels: Record<string, string> = {
  requested: 'Awaiting confirmation',
  proposed: 'Alternative time proposed',
  confirmed: 'Confirmed',
  rejected: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

function formatViewingTime(value: string): string {
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Africa/Lusaka',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' CAT';
}

function viewingFeedback(value: string, error = false) {
  const target = document.getElementById(
    'customer-viewings-feedback'
  );

  if (target) {
    target.textContent = value;
    target.setAttribute('data-error', String(error));
  }
}

function customerViewingSessionIsCurrent(userId: string, signal: AbortSignal) {
  const main = document.querySelector<HTMLElement>('.account-main');

  return Boolean(
    !signal.aborted &&
    main &&
    !main.hidden &&
    main.dataset.verifiedUserId === userId
  );
}

async function loadCustomerViewings(signal: AbortSignal) {
  if (signal.aborted) return;
  const target = document.getElementById(
    'customer-viewings-list'
  );

  if (!target) return;

  const result = await client.rpc(
    'customer_list_viewing_appointments'
  );

  if (signal.aborted) return;
  if (result.error) throw result.error;

  if (!Array.isArray(result.data)) {
    throw new Error('Invalid viewing appointment response.');
  }

  const appointments = result.data as CustomerViewing[];
  const count = document.getElementById('account-viewing-count');
  if (count) count.textContent = `${appointments.length} appointment${appointments.length === 1 ? '' : 's'}`;

  if (!appointments.length) {
    target.innerHTML = `
      <p>No viewing appointments are linked to your account.</p>
      <p>Sign in before requesting a viewing to manage it here.</p>
      <a class="button button-dark" href="/properties.html">
        Browse properties
      </a>`;
    return;
  }

  target.innerHTML = appointments.map(item => {
    const label = viewingStatusLabels[item.status]
      ?? item.status;

    const canCancel = [
      'requested', 'proposed', 'confirmed'
    ].includes(item.status);

    const canAccept =
      item.status === 'proposed' &&
      Boolean(item.proposed_start) &&
      Date.parse(item.proposed_start ?? '') > Date.now();

    const statusMessage: Record<string, string> = {
      requested: 'Hilltop is reviewing your viewing request.',
      proposed: 'Hilltop has suggested an alternative viewing time.',
      confirmed: 'Your viewing appointment is confirmed.',
      rejected: 'Hilltop could not accommodate this request.',
      cancelled: 'This appointment has been cancelled.',
      completed: 'This viewing appointment has been completed.',
    };

    const history = Array.isArray(item.status_history)
      ? item.status_history
      : [];

    const actionAttributes = `
      data-viewing-id="${safeText(item.id)}"
      data-viewing-version="${safeText(item.updated_at)}"
    `;

    return `<article class="content-card">
      <p class="eyebrow">
        Viewing reference: ${safeText(item.id.slice(0, 8).toUpperCase())}
      </p>

      <h3>${safeText(item.property_title ?? 'Property viewing')}</h3>

      <p>Property: ${safeText(item.property_reference ?? 'Unavailable')}</p>

      <p><strong>${safeText(label)}</strong></p>

      <p>${safeText(statusMessage[item.status] ?? '')}</p>

      <p>
        Mode: ${safeText(item.mode === 'physical'
          ? 'In person'
          : 'Virtual')}
      </p>

      <p>
        Requested time:
        <strong>${safeText(formatViewingTime(item.preferred_start))}</strong>
      </p>

      ${item.proposed_start ? `
        <p>
          ${item.status === 'confirmed'
            ? 'Confirmed time'
            : 'Alternative time'}:
          <strong>${safeText(formatViewingTime(item.proposed_start))}</strong>
        </p>
      ` : ''}

      <p>Duration: ${safeText(String(item.duration_minutes))} minutes</p>

      ${canAccept ? `
        <button type="button"
          class="button button-yellow"
          data-customer-viewing-action="accept"
          ${actionAttributes}>
          Accept proposed time
        </button>
      ` : ''}

      ${canCancel ? `
        <button type="button"
          class="button"
          data-customer-viewing-action="cancel"
          ${actionAttributes}>
          Cancel viewing
        </button>
      ` : ''}

      <details>
        <summary>Appointment history</summary>
        <ol>
          ${history.map(entry => `
            <li>
              ${safeText(viewingStatusLabels[entry.new_status]
                ?? entry.new_status)}
              <small>
                ${safeText(formatViewingTime(entry.created_at))}
              </small>
            </li>
          `).join('')}
        </ol>
      </details>
    </article>`;
  }).join('');
}

async function manageCustomerViewing(
  button: HTMLButtonElement,
  userId: string,
  signal: AbortSignal
) {
  if (
    viewingActionPending ||
    !customerViewingSessionIsCurrent(userId, signal)
  ) return;

  const id = button.dataset.viewingId;
  const version = button.dataset.viewingVersion;
  const action = button.dataset.customerViewingAction;

  if (
    !id ||
    !version ||
    (action !== 'accept' && action !== 'cancel')
  ) {
    viewingFeedback(
      'Refresh your appointments and try again.',
      true
    );
    return;
  }

  const confirmation = action === 'accept'
    ? 'Accept this proposed viewing time?'
    : 'Cancel this viewing appointment?';

  if (!window.confirm(confirmation)) return;

  const release = actionGate.acquire(signal);
  if (!release) return;
  viewingActionPending = true;

  const controls = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      '[data-customer-viewing-action]'
    )
  );

  controls.forEach(control => control.disabled = true);

  viewingFeedback('Saving your appointment...');

  try {
    const result = await client.rpc(
      'customer_manage_viewing_appointment',
      {
        p_appointment_id: id,
        p_action: action,
        p_expected_updated_at: version,
      }
    );

    if (!customerViewingSessionIsCurrent(userId, signal)) return;

    if (result.error) {
      if (result.error.code === '40001') {
        await loadAccountSection(
          signal,
          'customer-viewings-list',
          () => loadCustomerViewings(signal)
        );

        throw new Error(
          'Your appointment has changed. Review the latest details.'
        );
      }

      if (result.error.code === '23P01') {
        throw new Error(
          'This time is no longer available. Contact Hilltop for another time.'
        );
      }

      if (result.error.code === '42501') {
        await loadAccountSection(
          signal,
          'customer-viewings-list',
          () => loadCustomerViewings(signal)
        );

        throw new Error(
          'This appointment is no longer available to your account.'
        );
      }

      if (result.error.code === '22023') {
        throw new Error(
          'This proposed time is no longer valid. Contact Hilltop.'
        );
      }

      if (result.error.code === '23514') {
        throw new Error(
          'This appointment action is no longer available.'
        );
      }

      throw new Error(
        'Your appointment could not be updated. Refresh and try again.'
      );
    }

    const expectedStatus = action === 'accept'
      ? 'confirmed'
      : 'cancelled';

    if (
      !result.data ||
      result.data.id !== id ||
      result.data.status !== expectedStatus
    ) {
      throw new Error(
        'Appointment update could not be verified. Refresh before retrying.'
      );
    }

    try {
      await loadCustomerViewings(signal);

      if (customerViewingSessionIsCurrent(userId, signal)) {
        viewingFeedback(action === 'accept'
          ? 'Your viewing appointment has been confirmed.'
          : 'Your viewing appointment has been cancelled.');
      }
    } catch {
      if (customerViewingSessionIsCurrent(userId, signal)) {
        viewingFeedback(
          'Appointment saved. Refresh your account to see the latest status.'
        );
      }
    }
  } catch (error) {
    if (customerViewingSessionIsCurrent(userId, signal)) {
      viewingFeedback(
        error instanceof Error
          ? error.message
          : 'The appointment action could not be completed.',
        true
      );
    }
  } finally {
    release();
    viewingActionPending = false;

    controls.forEach(control => {
      if (control.isConnected) control.disabled = false;
    });
  }
}
export async function mountAccount(session: VerifiedAccountSession, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  if (mountedSignal && !mountedSignal.aborted) throw new Error('Account already mounted.');
  if (
    !session.user ||
    !session.profile ||
    session.user.id !== session.profile.id ||
    !session.profile.is_active
  ) {
    throw new Error('Verified active account required.');
  }
  mountedSignal = signal;
  sectionLoaders.clear();
  signal.addEventListener('abort', () => sectionLoaders.clear(), { once: true });

  const welcome = document.querySelector<HTMLElement>('#account-overview h1');
  if (welcome && session.profile.full_name?.trim()) welcome.textContent = `Welcome, ${session.profile.full_name.trim().split(/\s+/)[0]}.`;
  const form = document.querySelector<HTMLFormElement>('#profile-form');
  if (form) {
    (form.elements.namedItem('full_name') as HTMLInputElement).value = session.profile.full_name ?? '';
    (form.elements.namedItem('phone') as HTMLInputElement).value = session.profile.phone ?? '';
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (signal.aborted || actionGate.busy()) return;
      const data = new FormData(form);
      const fullName=String(data.get('full_name')??'').trim();
      const phone=String(data.get('phone')??'').trim();
      if(fullName.length<2||fullName.length>120){setFeedback('Enter your full name.',true);return;}
      await runAccountAction(signal, form, async () => {
        const result = await client.from('profiles').update({ full_name: fullName, phone })
          .eq('id', session.user.id).select('id,full_name,phone').single();
        if (signal.aborted) return;
        const row = requirePersisted(result, 'Your profile could not be saved.');
        if (row.id !== session.user.id || row.full_name !== fullName || (row.phone ?? '') !== phone) throw new Error('Your profile could not be verified.');
        setFeedback('Profile saved.');
      });
    }, { signal });
  }

  const viewingSection = document.getElementById(
    'customer-viewings-section'
  );

  if (viewingSection) {
    viewingSection.hidden = session.profile.role !== 'customer';
  }

  await Promise.all([
    ...(session.profile.role === 'customer'
      ? [loadAccountSection(
          signal,
          'customer-viewings-list',
          () => loadCustomerViewings(signal)
        )]
      : []),
    loadAccountSection(signal, 'saved-list', async () => {
      const result = await client
        .from('saved_properties')
        .select('property_id,created_at,property:properties(id,title,slug,price,currency,status)')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false });
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('saved-list');
      if (!target) return;
      const count = document.getElementById('account-saved-count');
      if (count) count.textContent = `${result.data.length} saved propert${result.data.length === 1 ? 'y' : 'ies'}`;
      target.innerHTML = (result.data ?? []).map((item) => {
        const property = Array.isArray(item.property) ? item.property[0] : item.property;
        return `<article class="content-card"><b>${safeText(property?.title ?? 'Unavailable saved listing')}</b><span> · ${property?.price == null ? 'Unavailable listing' : `${safeText(property.currency)} ${property.price}`}</span>${property?.slug && property.status === 'published' ? `<a href="/property/${encodeURIComponent(property.slug)}">View property</a>` : ''}<button data-remove-saved="${safeText(item.property_id)}">Remove</button></article>`;
      }).join('') || '<div class="account-empty"><h3>Your next favourite property is waiting.</h3><p>Explore the property catalogue and save properties that interest you.</p><a class="button button-dark" href="/properties.html">Browse properties</a></div>';
    }),
    loadAccountSection(signal, 'search-list', async () => {
      const result = await client
        .from('saved_searches')
        .select('id,name,filters,alert_enabled,updated_at')
        .eq('user_id', session.user.id)
        .order('updated_at', { ascending: false });
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('search-list');
      if (!target) return;
      const count = document.getElementById('account-search-count');
      if (count) count.textContent = `${result.data.length} saved search${result.data.length === 1 ? '' : 'es'}`;
      target.innerHTML = (result.data ?? []).map((item) => {
        const params = searchParamsFromFilters({
          ...item.filters,
          page: 1,
          pageSize: 8,
        } as SearchFilters);
        return `<article class="content-card"><b>${safeText(item.name)}</b><span> · alerts ${item.alert_enabled ? 'on' : 'paused'}</span><a href="/properties.html?${safeText(params)}">View results</a><button data-toggle-search="${safeText(item.id)}" data-enabled="${item.alert_enabled}">${item.alert_enabled ? 'Pause alerts' : 'Enable alerts'}</button><button data-remove-search="${safeText(item.id)}">Delete</button></article>`;
      }).join('') || '<p>No saved searches yet. Create one from the property catalogue.</p>';
    }),
    loadAccountSection(signal, 'notification-list', async () => {
      const result = await client
        .from('system_notifications')
        .select('id,title,body,read_at,created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('notification-list');
      if (!target) return;
      const count = document.getElementById('account-notification-count');
      if (count) count.textContent = `${result.data.length} notification${result.data.length === 1 ? '' : 's'}`;
      target.innerHTML = (result.data ?? []).map((item) =>
        `<article class="content-card"><b>${safeText(item.title)}</b><p>${safeText(item.body)}</p><small>${new Date(item.created_at).toLocaleString()}</small>${item.read_at ? '' : `<button data-read-notification="${safeText(item.id)}">Mark read</button>`}</article>`
      ).join('') || '<p>No alerts yet.</p>';
    }),
    loadAccountSection(signal, 'submission-list', async () => {
      const result = await client
        .from('property_submissions')
        .select('id,title,status,review_notes,created_at')
        .eq('owner_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('submission-list');
      if (!target) return;
      target.innerHTML = (result.data ?? []).map((item) =>
        `<article class="content-card"><b>${safeText(item.title)}</b><span> · ${safeText(item.status)}</span>${item.review_notes ? `<p>${safeText(item.review_notes)}</p>` : ''}</article>`
      ).join('') || '<p>No property submissions yet.</p>';
    }),
    loadAccountSection(signal, 'lease-list', async () => {
      const result = await client
        .from('leases')
        .select('id,status,starts_on,ends_on,rent_amount,currency,property:properties(title),maintenance:maintenance_requests(id,title,status,created_at)')
        .or(`tenant_id.eq.${session.user.id},landlord_id.eq.${session.user.id}`)
        .order('created_at', { ascending: false })
        .limit(100);
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('lease-list');
      if (!target) return;
      target.innerHTML = (result.data ?? []).map((item) => {
        const property = Array.isArray(item.property) ? item.property[0] : item.property;
        const maintenance = Array.isArray(item.maintenance) ? item.maintenance : [];
        return `<article class="content-card"><b>${safeText(property?.title)}</b><span> · ${safeText(item.status)} · ${safeText(item.currency)} ${item.rent_amount}</span><p>${item.starts_on} to ${item.ends_on}</p>${maintenance.map((request) => `<small>${safeText(request.title)} · ${safeText(request.status)}</small>`).join('<br>')}<form data-maintenance="${safeText(item.id)}"><input name="title" required minlength="3" maxlength="180" placeholder="Maintenance issue"/><textarea name="description" required minlength="10" maxlength="4000" placeholder="Describe the issue"></textarea><select name="priority"><option>normal</option><option>low</option><option>high</option><option>urgent</option></select><button>Report issue</button></form></article>`;
      }).join('') || '<p>No leases are linked to this account.</p>';
    }),
    loadAccountSection(signal, 'offer-list', async () => {
      const result = await client
        .from('property_offers')
        .select('id,amount,currency,status,created_at,property:properties(title,slug),milestones:transaction_milestones(title,due_at,completed_at,position)')
        .eq('buyer_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('offer-list');
      if (!target) return;
      target.innerHTML = (result.data ?? []).map((item) => {
        const property = Array.isArray(item.property) ? item.property[0] : item.property;
        const milestones = Array.isArray(item.milestones) ? item.milestones : [];
        return `<article class="content-card"><b>${safeText(property?.title)}</b><span> · ${safeText(item.currency)} ${item.amount} · ${safeText(item.status)}</span>${milestones.sort((a, b) => a.position - b.position).map((milestone) => `<p>${milestone.completed_at ? '✓' : '○'} ${safeText(milestone.title)}${milestone.due_at ? ` · ${new Date(milestone.due_at).toLocaleDateString()}` : ''}</p>`).join('')}</article>`;
      }).join('') || '<p>No offers submitted.</p>';
    }),
    loadAccountSection(signal, 'service-request-list', async () => {
      const result = await client
        .from('property_service_requests')
        .select('id,kind,status,requirements,created_at')
        .eq('customer_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('service-request-list');
      if (!target) return;
      target.innerHTML = (result.data ?? []).map((item) =>
        `<article class="content-card"><b>${safeText(item.kind)}</b><span> · ${safeText(item.status)}</span><p>${safeText(item.requirements)}</p></article>`
      ).join('') || '<p>No specialist requests yet.</p>';
    }),
    loadAccountSection(signal, 'history-list', async () => {
      const result = await client
        .from('enquiries')
        .select('id,type,status,created_at,property:properties(title)')
        .eq('customer_id', session.user.id)
        .order('created_at', { ascending: false });
      if (signal.aborted) return;
      if (result.error) throw result.error;
      if (!Array.isArray(result.data)) throw new Error('Invalid account section response.');
      const target = document.getElementById('history-list');
      if (!target) return;
      target.innerHTML = (result.data ?? []).map((item) => {
        const property = Array.isArray(item.property) ? item.property[0] : item.property;
        return `<article class="content-card"><b>${safeText(property?.title ?? 'General enquiry')}</b><span> · ${safeText(item.type)} · ${safeText(item.status)} · ${new Date(item.created_at).toLocaleDateString()}</span></article>`;
      }).join('') || '<p>No enquiries yet.</p>';
    }),
  ]);

  if (signal.aborted) return;
  document.querySelectorAll<HTMLButtonElement>('[data-service-kind]').forEach(button => button.addEventListener('click', () => {
    const select = document.querySelector<HTMLSelectElement>('#service-request-form select[name="kind"]');
    if (!select) return;
    select.value = button.dataset.serviceKind ?? '';
    select.focus();
    select.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, { signal }));
  document.addEventListener('click', async (event) => {
    if (signal.aborted || !(event.target instanceof Element)) return;
    const target = event.target;
    const viewingButton = target.closest<HTMLButtonElement>(
      '[data-customer-viewing-action]'
    );

    if (viewingButton) {
      if (session.profile.role === 'customer') {
        await manageCustomerViewing(
          viewingButton,
          session.user.id,
          signal
        );
      }
      return;
    }

    const button = target.closest<HTMLButtonElement>('button[data-remove-saved], button[data-remove-search], button[data-toggle-search], button[data-read-notification]');
    if (!button || button.disabled || actionGate.busy()) return;
    const { removeSaved, removeSearch, toggleSearch, readNotification } = button.dataset;
    await runAccountAction(signal, button, async () => {
      let section: string;
      let message = 'Account action saved.';
      if (removeSaved) {
        const row = requireAccountMutationRecord(await client.from('saved_properties').delete()
          .eq('user_id',session.user.id).eq('property_id',removeSaved)
          .select('property_id').maybeSingle(), 'Saved property could not be removed.');
        if (!row || row.property_id !== removeSaved) throw new Error('Unconfirmed saved property removal.');
        section = 'saved-list';
        message = 'Saved property removed.';
      } else if (removeSearch) {
        const row = requireAccountMutationRecord(await client.from('saved_searches').delete()
          .eq('user_id',session.user.id).eq('id',removeSearch).select('id').maybeSingle(), 'Search could not be removed.');
        if (!row || row.id !== removeSearch) throw new Error('Unconfirmed search removal.');
        section = 'search-list';
      } else if (toggleSearch) {
        const enabled = button.dataset.enabled !== 'true';
        const row = requireAccountMutationRecord(await client.from('saved_searches').update({
          alert_enabled: enabled, last_checked_at: new Date().toISOString(),
        }).eq('user_id',session.user.id).eq('id',toggleSearch)
          .select('id,alert_enabled').single(), 'Search alert setting could not be confirmed.');
        if (!row || row.id !== toggleSearch || row.alert_enabled !== enabled) throw new Error('Unconfirmed alert setting.');
        section = 'search-list';
      } else if (readNotification) {
        const row = requireAccountMutationRecord(await client.from('system_notifications').update({read_at:new Date().toISOString()})
          .eq('user_id',session.user.id).eq('id',readNotification)
          .select('id,read_at').single(), 'Notification could not be marked read.');
        if (!row || row.id !== readNotification || !row.read_at) throw new Error('Unconfirmed notification update.');
        section = 'notification-list';
      } else return;
      if (signal.aborted) return;
      const refreshed = await refreshAccountSection(signal, section);
      if (!signal.aborted) setFeedback(refreshed ? message : `${message} Retry the section to see the latest information.`);
    });
  }, { signal });

  let draftPayload: string | undefined;
  let draftId: string | undefined;
  let documentState: { file: File; path: string; uploaded: boolean; recorded: boolean } | undefined;

  document.addEventListener('submit', async (event) => {
    if (signal.aborted || !(event.target instanceof HTMLFormElement)) return;
    const target = event.target;
    if (target.id === 'property-submission-form') {
      event.preventDefault();
      if (actionGate.busy()) return;
      const data = new FormData(target);
      const file = (target.elements.namedItem('document') as HTMLInputElement | null)?.files?.[0] ?? null;
      if (file instanceof File) {
        const documentError = validatePrivateDocument(file);
        if (documentError) {
          setFeedback(documentError, true);
          return;
        }
      }
      const payload = {
        owner_id: session.user.id,
        title: String(data.get('title')),
        listing_type: data.get('listing_type'),
        property_type: String(data.get('property_type')),
        address: String(data.get('address')),
        asking_price: data.get('asking_price') ? Number(data.get('asking_price')) : null,
        bedrooms: data.get('bedrooms') ? Number(data.get('bedrooms')) : null,
        bathrooms: data.get('bathrooms') ? Number(data.get('bathrooms')) : null,
        description: String(data.get('description')),
      };
      const fingerprint = JSON.stringify(payload);
      if (draftPayload !== undefined && draftPayload !== fingerprint) {
        setFeedback('A previous draft may already exist. Restore its original details or contact Hilltop before starting another submission.', true);
        return;
      }
      if (documentState && (file !== documentState.file)) {
        setFeedback('The previous document attempt must be resolved before changing the attachment.', true);
        return;
      }
      await runAccountAction(signal, target, async () => {
        const submissionField = target.elements.namedItem('submission_id') as HTMLInputElement | null;
        if (!submissionField) throw new Error('Missing draft reference.');
        const submissionId = draftId ?? crypto.randomUUID();
        draftId = submissionId;
        submissionField.value = submissionId;
        draftPayload = fingerprint;
        const existing = await client.from('property_submissions').select('id,status')
          .eq('id', submissionId).eq('owner_id', session.user.id).maybeSingle();
        if (signal.aborted) return;
        if (existing.error) throw existing.error;
        if (existing.data) {
          if (existing.data.id !== submissionId) throw new Error('Unexpected draft reference.');
          if (existing.data.status === 'submitted') {
            // A previous finalization may have succeeded despite a lost response.
            target.reset();
            draftPayload = undefined;
            draftId = undefined;
            documentState = undefined;
            const refreshed = await refreshAccountSection(signal, 'submission-list');
            if (!signal.aborted) setFeedback(refreshed ? 'Property submitted for staff review.' : 'Property submitted. Retry the section to see it.');
            return;
          }
          if (existing.data.status !== 'draft') throw new Error('This submission is no longer a draft.');
        } else {
          const created = await client.from('property_submissions').insert({
            ...payload, id: submissionId, status: 'draft',
          }).select('id').single();
          if (signal.aborted) return;
          if (requireAccountRecordId(requirePersisted(created, 'Draft could not be confirmed.')) !== submissionId) throw new Error('Unexpected draft reference.');
        }
        if (file instanceof File && file.size) {
          if (!documentState) {
            documentState = { file, path: `${session.user.id}/${submissionId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, uploaded: false, recorded: false };
            const upload = await client.storage.from('owner-submission-documents').upload(documentState.path, file, { contentType: file.type });
            if (signal.aborted) return;
            if (upload.error || upload.data?.path !== documentState.path) {
              setFeedback('Document upload could not be confirmed. Contact Hilltop to resolve this draft before retrying.', true);
              return;
            }
            documentState.uploaded = true;
          }
          if (!documentState.uploaded) {
            setFeedback('The previous document upload is unconfirmed. Contact Hilltop to resolve this draft.', true);
            return;
          }
          if (!documentState.recorded) {
            const path = documentState.path;
            const existingDocument = await client.from('property_submission_documents').select('id,submission_id,storage_path,original_name,document_type')
              .eq('submission_id', submissionId).eq('storage_path', path).maybeSingle();
            if (signal.aborted) return;
            if (existingDocument.error) throw existingDocument.error;
            const row = existingDocument.data ?? requirePersisted(await client.from('property_submission_documents').insert({
              submission_id: submissionId, storage_path: path, document_type: 'supporting_document', original_name: file.name,
            }).select('id,submission_id,storage_path,original_name,document_type').single(), 'Document record could not be confirmed.');
            if (signal.aborted) return;
            requireAccountRecordId(row);
            if (row.submission_id !== submissionId || row.storage_path !== path || row.original_name !== file.name || row.document_type !== 'supporting_document') throw new Error('Unexpected document record.');
            documentState.recorded = true;
          }
        }
        const submitted = await client.from('property_submissions').update({
          status: 'submitted', submitted_at: new Date().toISOString(),
        }).eq('id', submissionId).eq('owner_id', session.user.id).eq('status', 'draft').select('id,status').single();
        if (signal.aborted) return;
        const row = requirePersisted(submitted, 'Submission could not be confirmed.');
        if (row.id !== submissionId || row.status !== 'submitted') throw new Error('Unexpected submission result.');
        target.reset();
        draftPayload = undefined;
        draftId = undefined;
        documentState = undefined;
        const refreshed = await refreshAccountSection(signal, 'submission-list');
        if (!signal.aborted) setFeedback(refreshed ? 'Property submitted for staff review.' : 'Property submitted. Retry the section to see it.');
      });
      return;
    }
    const leaseId = target.dataset.maintenance;
    if (leaseId) {
      event.preventDefault();
      if (actionGate.busy()) return;
      const data = new FormData(target);
      await runAccountAction(signal, target, async () => {
        const result = await client.from('maintenance_requests').insert({
          lease_id: leaseId,
          created_by: session.user.id,
          title: String(data.get('title')),
          description: String(data.get('description')),
          priority: String(data.get('priority')),
        }).select('id,title,status,lease_id,created_by').single();
        if (signal.aborted) return;
        const row = requirePersisted(result, 'Maintenance request could not be confirmed.');
        requireAccountRecordId(row);
        if (row.lease_id !== leaseId || row.created_by !== session.user.id || row.title !== String(data.get('title')) || row.status !== 'open') throw new Error('Unexpected maintenance request.');
        const entry = document.createElement('p');
        entry.textContent = `${row.title} · ${row.status}`;
        target.before(entry);
        target.reset();
        setFeedback('Maintenance request submitted.');
      });
    }
  }, { signal });

  document.querySelector('#service-request-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (signal.aborted || actionGate.busy()) return;
    const target = event.currentTarget as HTMLFormElement;
    const data = new FormData(target);
    await runAccountAction(signal, target, async () => {
      const result = await client.from('property_service_requests').insert({
        customer_id: session.user.id,
        kind: data.get('kind'),
        requirements: String(data.get('requirements')),
        budget: data.get('budget') ? Number(data.get('budget')) : null,
        preferred_contact: data.get('preferred_contact'),
        timezone: String(data.get('timezone') || '') || null,
      }).select('id,customer_id,kind,requirements,status').single();
      if (signal.aborted) return;
      const row = requirePersisted(result, 'Specialist request could not be confirmed.');
      requireAccountRecordId(row);
      if (row.customer_id !== session.user.id || row.kind !== data.get('kind') || row.requirements !== String(data.get('requirements')) || row.status !== 'new') throw new Error('Unexpected specialist request.');
      target.reset();
      const refreshed = await refreshAccountSection(signal, 'service-request-list');
      if (!signal.aborted) setFeedback(refreshed ? 'Specialist request submitted.' : 'Specialist request submitted. Retry the section to see it.');
    });
  }, { signal });
}
