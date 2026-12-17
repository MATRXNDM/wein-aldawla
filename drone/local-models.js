// Hand-built Blender areas (blender-city tool): each replaces the Google tiles inside its circle with our own GLB.
// The model's z=0 is the ground at its anchor; the real height is sampled from the Google tiles before cutting them.
const LOCAL_MODELS = [
  // Haram model switched off 15 Dec 2026: Google's tiles look more real there. Uncomment to try it again.
  // { id: 'haram', name: 'المسجد الحرام', url: 'models/haram/city.glb', lat: 21.42250, lon: 39.82620, radius: 700,
  //   groundProbe: [21.42214, 39.82620] },   // a mataf point ~40 m south of the Kaaba (open floor, nothing on top)
];
async function addLocalModels() {
  if (/[?&]nolocal\b/.test(location.search) || !tiles) return;
  const polys = [];
  for (const m of LOCAL_MODELS) {
    try {
      let h = 0;
      try {
        const [c] = await scene.sampleHeightMostDetailed([Cesium.Cartographic.fromDegrees(m.groundProbe[1], m.groundProbe[0])], [tiles]);
        if (c && Number.isFinite(c.height)) h = c.height;
      } catch (_) {}
      const model = await Cesium.Model.fromGltfAsync({
        url: m.url,
        modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(m.lon, m.lat, h)),
        shadows: Cesium.ShadowMode.DISABLED,
      });
      scene.primitives.add(model);
      const ring = [];
      for (let i = 0; i < 48; i++) {
        const a = i / 48 * 2 * Math.PI, r = m.radius * 0.98;
        ring.push(Cesium.Cartesian3.fromDegrees(m.lon + r * Math.sin(a) / (111320 * Math.cos(m.lat * Math.PI / 180)), m.lat + r * Math.cos(a) / 110540));
      }
      polys.push(new Cesium.ClippingPolygon({ positions: ring }));
      console.info(`local model ${m.id} at ${h.toFixed(1)} m`);
    } catch (err) { console.warn('local model failed', m.id, err); }
  }
  if (polys.length) tiles.clippingPolygons = new Cesium.ClippingPolygonCollection({ polygons: polys });
}
