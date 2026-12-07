const fs=require('node:fs'),path=require('node:path');
const c2={Europe:'ALB AND AUT BLR BEL BIH BGR HRV CZE DNK EST FIN FRA DEU GRC HUN ISL IRL ITA LVA LIE LTU LUX MLT MDA MCO MNE NLD MKD NOR POL PRT ROU RUS SMR SRB SVK SVN ESP SWE CHE UKR GBR VAT XKX',Asia:'AFG ARM AZE BGD BTN BRN KHM CHN GEO IND IDN JPN KAZ PRK KOR KGZ LAO MYS MDV MNG MMR NPL PAK PHL SGP LKA TJK THA TLS TKM UZB VNM TWN'};
module.exports=Object.entries(c2).flatMap(([continent,codes])=>codes.split(' ').map(iso=>({iso,continent})));
