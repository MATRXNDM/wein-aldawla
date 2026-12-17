// Owns night lighting, the sequential governorate tour and clean photo view.
// Tour timing uses visible frames and the existing flight interpolator.
const nightStage = scene.postProcessStages.add(Cesium.PostProcessStageLibrary.createBrightnessStage());
nightStage.uniforms.brightness = .38;
function applyNightMode() {
  viewer.clock.currentTime = Cesium.JulianDate.fromIso8601(prefs.nightMode ? '2026-06-21T20:00:00Z' : '2026-06-21T09:00:00Z');
  // Photographic tiles contain baked daylight; darken the canvas, not HTML labels.
  nightStage.enabled = prefs.nightMode;
}
$('nightMode').addEventListener('input',applyNightMode);
applyNightMode();

let tour = null;
const tourButton = document.createElement('button');
tourButton.textContent = 'جولة'; tourButton.setAttribute('aria-pressed','false');
$('tools').append(tourButton);
function stopTour() {
  if (!tour) return;
  tour = null; flight = null; resetInput();
  aim.heading = st.heading; aim.look = st.look;
  tourButton.textContent = 'جولة'; tourButton.setAttribute('aria-pressed','false');
}
const exploreFlyTo = flyTo;
flyTo = function(target) { stopTour(); return exploreFlyTo(target); };
function nextTourStop() {
  if (!tour || tour.index >= tour.stops.length) { stopTour(); return; }
  const upcoming=tour.stops[tour.index];
  if(typeof lazyCountries!=='undefined'&&lazyCountries.has(upcoming.properties.iso)&&!countryRegions.has(upcoming.properties.iso)){
    const current=tour;
    if(current.loading)return;current.loading=true;
    ensureCountry(upcoming.properties.iso).then(()=>{if(tour===current){current.loading=false;nextTourStop();}})
      .catch(()=>{if(tour===current)stopTour();});
    return;
  }
  const region = tour.stops[tour.index++], [lon,lat] = region.center;
  const distance = Math.hypot((lon-st.lon)*111320*Math.cos(st.lat*Math.PI/180),(lat-st.lat)*111320);
  exploreFlyTo({lon,lat,h:3000});
  flight.duration = Math.max(10000,distance/1200*1000);
  tour.wait = 3;
  tourButton.textContent = 'وقّف الجولة · ' + (region.properties.ar + (region.properties.arMissing ? ' *' : ''));
}
tourButton.onclick = () => {
  if (document.hidden) return;
  if (tour) { stopTour(); return; }
  const stops = REG.filter(f => f.center && f.center.every(Number.isFinite)).map(f=>({properties:f.properties,center:f.center}));
  if (!stops.length) { tourButton.textContent = 'ناطرين المحافظات…'; return; }
  tour = {stops,index:0,wait:0};
  tourButton.setAttribute('aria-pressed','true'); nextTourStop();
};
function advanceTour(dt) {
  if (!tour || flight || document.hidden) return;
  tour.wait -= dt;
  if (tour.wait <= 0) nextTourStop();
}
// Capture runs before shortcuts and input fields, so every key stops the tour.
addEventListener('keydown',stopTour,true);
addEventListener('pointerdown',e => { if (e.target !== tourButton) stopTour(); },true);

let photoMode = false;
const photoButton = document.createElement('button');
photoButton.textContent = 'تصوير'; photoButton.title = 'وضع التصوير — P';
photoButton.setAttribute('aria-pressed','false'); $('tools').append(photoButton);
const photoExit = document.createElement('button');
photoExit.id = 'photo-exit'; photoExit.textContent = 'ارجع من التصوير'; photoExit.hidden = true;
document.body.append(photoExit);
function togglePhoto() {
  photoMode = !photoMode;
  resetInput(); document.exitPointerLock?.();
  document.body.classList.toggle('photo-mode',photoMode);
  photoExit.hidden = !photoMode;
  photoButton.setAttribute('aria-pressed',String(photoMode));
  if (photoMode) { document.activeElement?.blur(); photoExit.focus(); }
  else photoButton.focus();
}
photoButton.onclick = photoExit.onclick = shortcuts.KeyP = togglePhoto;
$('keys').append(' · P تصوير');
$('legend').append(document.createElement('br'),'جولة بين المحافظات · P تصوير · منظر ليلي بالإعدادات');
const exploreHelp = document.createElement('p');
exploreHelp.textContent = '«منظر ليلي» بالإعدادات بيغيّر الوقت وبيعتّم المنظر، والأسامي بتضل واضحة. «جولة» بتطير بهدوء لمراكز المحافظات وحدة ورا التانية؛ أي مفتاح أو ضغطة عالمنظر بتوقّفها، وبالتلفون في زر «وقّف الجولة». P أو «تصوير» بيخفي اللوحات والأسامي؛ P بيرجّعهم، وبالتلفون في زر للرجعة. فيك تاخد لقطة شاشة من جهازك.';
$('help-panel').append(exploreHelp);
