// Metadata-only filtering: typing never requests geometry or changes the flight.
const pickerContinents = {Africa:'أفريقيا',Asia:'آسيا',Europe:'أوروبا',Americas:'الأميركيتين',Oceania:'أوقيانوسيا'};
const pickerAfrica = new Set('EGY DZA COM DJI LBY MAR MRT SOM SDN TUN ETH ERI SSD TCD NER MLI'.split(' '));
let pickerRows = [], pickerChoice = '';
const countryQuery = value => String(value || '').normalize('NFKD').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').toLowerCase().trim();
function renderCountryPicker(rows) {
  const picker=$('country-picker'), input=$('country-search');
  if(rows) {
    pickerRows=rows.map(row=>({...row,continent:row.continent || (pickerAfrica.has(row.iso)?'Africa':'Asia')}));
    pickerChoice=picker.value || pickerChoice;
  }
  const query=countryQuery(input.value), matches=pickerRows.filter(row=>countryQuery(row.name+' '+row.iso).includes(query));
  if(picker.value) pickerChoice=picker.value;
  picker.replaceChildren();
  for(const [continent,label] of Object.entries(pickerContinents)) {
    const countries=matches.filter(row=>row.continent===continent).sort((a,b)=>a.name.localeCompare(b.name,'ar'));
    if(!countries.length) continue;
    const group=document.createElement('optgroup'); group.label=label;
    for(const row of countries) {
      const option=document.createElement('option'); option.value=row.iso; option.textContent=row.name; group.append(option);
    }
    picker.append(group);
  }
  // Never silently select or fly to the first search result.
  picker.value=matches.some(row=>row.iso===pickerChoice)?pickerChoice:'';
  picker.disabled=!matches.length;
  $('country-fly').disabled=!picker.value;
  $('country-search-status').textContent=matches.length?'':'ما لقينا دولة بهالاسم.';
  filterCountryDestinations();
  input.oninput=()=>renderCountryPicker();
}
