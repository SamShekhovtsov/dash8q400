// SPDX-License-Identifier: GPL-3.0-only
// Aircraft-specific build of the shared flyPad. Match only the maintained
// sources. Never rewrite third-party code or the Saab source checkout.
import {readFileSync} from 'node:fs';
import {relative,extname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function labels(text) {
  return text.replaceAll('Saab340EFB','Q400EFB').replaceAll('BsbSaab340Efb','BsbQ400Efb')
    .replaceAll('bsb-saab340-efb','bsb-q400-efb').replaceAll('beyondskyblue-saab340b','beyondskyblue-dash8q400')
    .replaceAll('SF34','DH8D').replaceAll('Saab 340B','Dash 8 Q400').replaceAll('SAAB 340B','DASH 8 Q400')
    .replaceAll('Saab 340','Dash 8').replace(/\bSaab\b/g,'Q400').replaceAll('saab340.svg','q400.svg');
}

export function adapt(file,source) {
  let s=source;
  function edit(match,replacement) {
    const old=s;
    s=s.replace(match,()=>replacement);
    if(s===old) throw Error('Review Q400 integration for '+file+' at '+match);
  }
  switch(file) {
    case 'src/profile.ts':
      edit('c.passengerSeats > 37','c.passengerSeats > 80');
      edit('[1, 2, ...c.zones.map(z => z.stationIndex), profile.baggage.stationIndex]',
           '[1, ...c.zones.map(z => z.stationIndex), profile.baggage.stationIndex, 7, c.cabinCrewStationIndex]');
      edit(/if \(indices.length[^\n]+/,'if (indices.length!==8 || new Set(indices).size!==8 || indices.some(i=>!Number.isInteger(i)||i<1||i>8)) fail("station indices");');
      edit('!c.zones.some(z => z.stationIndex === c.cabinCrewStationIndex)','c.cabinCrewStationIndex!==8');
      break;
    case 'src/adapter.ts':
      edit('length: 7','length: 8');
      edit("'PAYLOAD STATION COUNT', 'number') !== 7","'PAYLOAD STATION COUNT', 'number') !== 8");
      break;
    case 'src/loading.ts':
      edit('new Array<number>(7)','new Array<number>(8)');
      edit('stations[i] = bounded','stations[0] += bounded');
      edit('stations[profile.baggage.stationIndex - 1] = kgToLb(holdKg);',
           'stations[5]=kgToLb(holdKg)*.4; stations[6]=kgToLb(holdKg)*.6;');
      break;
    case 'src/manifest.ts':
      edit('[weights[0]!, weights[1]!]','[weights[0]!/2,weights[0]!/2]');
      break;
    case 'src/simbrief.ts':
      edit(/const upperAirframe[\s\S]+?(?=const maxTowKg)/,
           'if (/\\b(?:DH8[ABC]|Q[123]00)\\b/i.test(airframeName)) throw Error("Expected Q400 airframe");\n  ');
      edit(/const towMatchesB[\s\S]+?(?=const originIcao)/,
           'for(const [mass,lo,hi] of [[maxTowKg,60000,68000],[maxZfwKg,50000,61000],[maxLdwKg,56000,65000]]) if(mass!==null && !inSaab340bRange(mass,lo,hi)) throw Error("Check DH8D airframe masses");\n  ');
      edit(/\(state\.stationWeightsLb\[0\]![^\n]+?slice\(0, 2\)/,
           'state.stationWeightsLb[0]! > 0 ? [state.stationWeightsLb[0]/2,state.stationWeightsLb[0]/2]');
      break;
    case 'web/loading-pages.tsx':
      edit(/const zoneNames = .*;/,'const zoneNames = profile.cabin.zones.map(z=>z.id);');
      edit('lbToKg(state.stationWeightsLb[4])','lbToKg(state.stationWeightsLb[5]+state.stationWeightsLb[6])');
      edit('state.stationWeightsLb.slice(0, 2)','[state.stationWeightsLb[0]/2,state.stationWeightsLb[0]/2]');
      edit('state?.stationWeightsLb[4] ?? null','state ? state.stationWeightsLb[5]+state.stationWeightsLb[6] : null');
      edit(/\['Pilot','Copilot'.*?\]/,"['Flight crew',...zoneNames,'Forward baggage','Aft baggage','Cabin crew']");
      break;
    case 'web/loading-visuals.tsx':
      edit('minW = 18000, maxW = 31000','minW = 36000, maxW = 68000');
      edit('[19000, 22000, 25000, 28000, 30000]','[38000,45000,52000,59000,66000]');
      edit('const zone = (row < 5 ? 0 : 2) + (left ? 0 : 1);','const zone = row<5?0:row<10?1:row<16?2:3;');
      edit('148 + row * 44','148 + row * 24');
      edit('162 + row * 44','158 + row * 24');
      edit('width="28" height="18"','width="20" height="18"');
      s=s.replaceAll('34-seat','80-seat').replace('ROWS 1-5','ROWS 1-10').replace('ROWS 6-11','ROWS 11-20');
      break;
    case 'web/applications.tsx':
      edit('syncFmsOfp(trimmedId)','syncFmsOfp(trimmedId,plan)');
      break;
    case 'web/simbrief-bridge.ts':
      edit('syncFmsOfp(pilotId: string)','syncFmsOfp(pilotId: string, plan: DispatchPlan)');
      edit("kind: 'sync-ofp',","kind: 'sync-ofp', origin:plan.origin, destination:plan.destination, fixes:plan.fixes.filter(f=>!f.inProcedure).map(f=>f.ident),");
      break;
  }
  return labels(s.replaceAll('425 US gal','874 US gal'));
}

export function aircraftPlugin(root) {
  const profile=fileURLToPath(new URL('./q400.json',import.meta.url));
  return {name:'dh8d',setup(build){
    build.onResolve({filter:/saab340b\.json$/},()=>({path:profile}));
    build.onLoad({filter:/\.tsx?$/},({path})=>{
      const file=relative(root,path).replaceAll('\\','/');
      if(!/^(src|web)\//.test(file)) return;
      return {contents:adapt(file,readFileSync(path,'utf8')),loader:extname(path).slice(1)};
    });
  }};
}
