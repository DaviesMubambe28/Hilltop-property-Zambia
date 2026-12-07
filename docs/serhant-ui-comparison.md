# Hilltop / SERHANT visual comparison

This audit records the implementation pass requested in the Hilltop visual transformation brief. Reference pages were identified from `serhant.com`; direct fetching was unavailable in the cloud environment (proxy returned HTTP 403), so the comparison uses the supplied brief, existing reference screenshots and the rendered Hilltop pages.

| Reference direction | Hilltop route | Layout / component correction | Responsive verification |
| --- | --- | --- | --- |
| SERHANT home | `/` | Cinematic editorial hero, floating capsule navigation, centred Buy/Rent/Land/Commercial search, editorial property and location sections | 320, 390, 768, 1024, 1440, 1920 |
| SERHANT buy / rent | `/properties.html?listing=sale` / `?listing=rent` | Shared catalogue shell, consistent image ratios, filters, sorting, map/list controls and honest unavailable state | Six-width overflow audit |
| SERHANT development | `/developments.html` | New editorial route with verified-content empty state; no projects fabricated | Desktop/mobile screenshots |
| SERHANT property detail | `/property.html` and `/property/:slug` | Photography-first detail hierarchy, gallery/lightbox, price/specification grouping, enquiry and related-property paths | Desktop/mobile audit |
| SERHANT sell | `/sell.html` | Editorial selling hero, process explanation, validated enquiry form and clear CTA | Six-width overflow audit |
| SERHANT teams / about | `/about.html` | Brand story, services, published-team and office data states, trust section | Six-width overflow audit |
| SERHANT contact | `/contact.html` | Office/contact hierarchy, enquiry form and recovery states | Six-width overflow audit |
| SERHANT editorial | `/resources.html`, `/neighbourhood-guides.html`, `/neighbourhood.html` | Editorial headers, guide navigation, authentic-location copy and unavailable-data states | Six-width overflow audit |
| Customer tools | `/saved.html`, `/compare.html`, `/account.html` | Shared navigation, readable cards/tables and preserved customer workflows | Desktop/mobile audit |

## Verification record

- Rendered screenshots were captured for desktop and mobile routes in `/tmp/hilltop-phase2-audit` and packaged as `hilltop-phase2-final-screenshots.zip`.
- A six-width Playwright audit covered 10 major routes at 320, 390, 768, 1024, 1440 and 1920 pixels.
- The 320px overflow found in the public header was corrected with a compact mobile action state; the rerun reported no horizontal overflow across all audited routes.
- No production inventory, development projects or agent directory entries were invented. Empty states explain what is unavailable and provide a contact path.
