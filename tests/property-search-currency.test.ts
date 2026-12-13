import {beforeEach,describe,expect,it,vi} from 'vitest';
const mock=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn()}));
vi.mock('../src/supabase',()=>({requireSupabase:()=>({rpc:mock.rpc,from:mock.from})}));
import {listProperties} from '../src/services/properties';

beforeEach(()=>vi.resetAllMocks());
describe('property search currency contract',()=>{
  it('passes all active filters and currency to the versioned RPC',async()=>{
    mock.rpc.mockResolvedValue({data:[],error:null});
    const locationId=crypto.randomUUID();
    const typeId=crypto.randomUUID();
    await listProperties({
      listingType:'sale',currency:'USD',minPrice:100,maxPrice:200,locationId,propertyTypeId:typeId,
      bedrooms:3,bathrooms:2,minLandSize:400,minFloorSize:120,amenities:['solar','borehole'],
      sort:'priceAsc',page:1,pageSize:8,
    });
    expect(mock.rpc).toHaveBeenCalledWith('search_property_ids_v3',expect.objectContaining({
      p_currency:'USD',p_min_price:100,p_max_price:200,p_location_id:locationId,p_property_type_id:typeId,
      p_bedrooms:3,p_bathrooms:2,p_min_land_size_sqm:400,p_min_floor_size:120,
      p_amenities:['solar','borehole'],p_sort:'priceAsc',
    }));
  });
  it('passes land and farm taxonomy IDs through the same complete filter contract',async()=>{
    const typeIds=['plot-id','farm-id'];
    mock.from.mockReturnValue({select:()=>({in:vi.fn().mockResolvedValue({data:typeIds.map(id=>({id})),error:null})})});
    mock.rpc.mockResolvedValue({data:[],error:null});
    await listProperties({propertyTypeSlug:'land-farms',province:'Lusaka',cityId:'city-id',
      minLandSize:4000,amenities:['security'],currency:'USD',sort:'sizeDesc',page:2,pageSize:8});
    expect(mock.rpc).toHaveBeenCalledWith('search_property_ids_v3',expect.objectContaining({
      p_property_type_ids:typeIds,p_province:'Lusaka',p_city_id:'city-id',
      p_min_land_size_sqm:4000,p_amenities:['security'],p_currency:'USD',
      p_sort:'sizeDesc',p_offset:8,
    }));
  });
});
