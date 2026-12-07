// Country navigation shares the existing teleport panel and stores no new geography.
const countryRegions = new Map();
let minimapCountry = null, selectedCountry = null;
function rememberCountry(iso) {
  if (!countryRegions.has(iso)) return;
  setMinimapCountry(iso);
  if (selectedCountry === iso) return;
  selectedCountry = iso;
  $('country-search').value = '';
  renderCountryPicker();
  $('country-picker').value = iso;
  pickerChoice = iso;
  $('country-fly').disabled = false;
  filterCountryDestinations();
  try { localStorage.setItem('drone-country',iso); } catch (_) {}
}
function filterCountryDestinations() {
  const iso=$('country-picker').value;
  $('country-fly').disabled=!iso;
  for (const item of $('destinations').children) item.hidden=item.dataset.country !== iso;
}
function countryLanding(features) {
  const f = features[0];
  if (!f || !Array.isArray(f.center) || !f.center.every(Number.isFinite)) return null;
  if (f.overview || f.invalidOutline) return f.center;
  if (holds(f,f.center)) return f.center;
  // A horizontal scan finds an interior point even for concave shapes and holes.
  for (const poly of polysOf(f.geometry)) {
    const ys = [...new Set(poly.flat().map(p=>p[1]))].sort((a,b)=>a-b);
    for (let i=1;i<ys.length;i++) {
      const y=(ys[i-1]+ys[i])/2, xs=[];
      for (const ring of poly) for (let j=1;j<ring.length;j++) {
        const a=ring[j-1],b=ring[j];
        if ((a[1]>y)!==(b[1]>y)) xs.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
      }
      xs.sort((a,b)=>a-b);
      for (let j=0;j+1<xs.length;j+=2) {
        const point=[(xs[j]+xs[j+1])/2,y];
        if (holds(f,point)) return point;
      }
    }
  }
  return f.center;
}
function initCountryPicker() {
  countryRegions.clear();
  for (const f of REG) {
    const iso=f.properties.iso;
    if (!countryRegions.has(iso)) countryRegions.set(iso,[]);
    countryRegions.get(iso).push(f);
  }
  const picker=$('country-picker'); picker.replaceChildren();
  renderCountryPicker([...countryRegions.keys()].map(iso=>({iso,name:COUNTRY[iso]})));
  picker.onchange=filterCountryDestinations;
  let saved=null;
  try { saved=localStorage.getItem('drone-country'); } catch (_) {}
  rememberCountry(countryRegions.has(saved) ? saved : 'PSE');
  $('country-fly').onclick=()=> {
    const iso=picker.value, features=countryRegions.get(iso);
    if (!features) return;
    const [lon,lat]=countryLanding(features);
    rememberCountry(iso); flyTo({lon,lat,h:3000});
  };
  // Restore only a valid saved choice; a first visit retains the original start.
  if (countryRegions.has(saved)) $('country-fly').onclick();
}
