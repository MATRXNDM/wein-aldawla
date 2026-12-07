// Remaining countries in C3; existing C1/B countries are excluded.
const c3={Africa:'AGO BEN BWA BFA BDI CPV CMR CAF COG COD CIV GNQ SWZ GAB GMB GHA GIN GNB KEN LSO LBR MDG MWI MUS MOZ NAM NGA RWA STP SEN SYC SLE ZAF TZA TGO UGA ZMB ZWE',Americas:'ATG ARG BHS BRB BLZ BOL BRA CAN CHL COL CRI CUB DMA DOM ECU SLV GRD GTM GUY HTI HND JAM MEX NIC PAN PRY PER KNA LCA VCT SUR TTO USA URY VEN',Oceania:'AUS FJI KIR MHL FSM NRU NZL PLW PNG WSM SLB TON TUV VUT'};
module.exports=Object.entries(c3).flatMap(([continent,codes])=>codes.split(' ').map(iso=>({iso,continent})));
