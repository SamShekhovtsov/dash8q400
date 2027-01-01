// Exercise the packaged instrument with independent buses and simulator inputs.
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const events=[];
let Systems, Route, Panel, now = 0, labels = [];
const sim = new Map([
    ["ELECTRICAL MAIN BUS VOLTAGE:1",28],["ELECTRICAL MAIN BUS VOLTAGE:2",28],
    ["AIRSPEED INDICATED",137],["GPS IS ACTIVE WAY POINT",1],["GPS WP NEXT ID","FIX"],
    ["PROP RPM:1",1020],["PROP RPM:2",850],["GEAR TOTAL PCT EXTENDED",100],
    ["INDICATED ALTITUDE",12340],["INDICATED ALTITUDE:2",12350],["INDICATED ALTITUDE:3",12360],
    ["KOHLSMAN SETTING MB:1",1013],["KOHLSMAN SETTING MB:2",1002],
    ["COM ACTIVE FREQUENCY:1",121.5],["NAV STANDBY FREQUENCY:2",112.75],
    ["TRANSPONDER CODE:1",435],["E:ZULU TIME",3661],["GPS WP ETE",182]
]);
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,
    "../PackageSources/html_ui/Pages/VCockpit/Instruments/BSBQ400/Panel.js"),"utf8")+"\nexpose(Q400Route,Q400Systems);", {
    expose:(cls,sys)=>{Route=cls;Systems=sys;},
    BaseInstrument: class {Update() {}},
    performance: {now:()=>now},
    registerInstrument: (_,cls)=>Panel=cls,
    SimVar: {SetSimVarValue:(key,unit,value)=>key.startsWith("L:")?sim.set(key,value):events.push(key),GetSimVarValue:key=>sim.get(key) ?? 0}
});
function check(index,expected,absent=[]) {
    const p=new Panel();
    p.urlConfig={index};
    let depth=0;
    p.ctx=new Proxy({
        save(){depth++;},restore(){assert(depth-->0);},
        fillText(t){labels.push(t);}
    },{get:(o,k)=>o[k]||((...args)=>args.forEach(v=>assert(Number.isFinite(v),String(k))))});
    function draw() {
        labels=[]; now+=100; p.Update();
        assert.equal(depth,0);
        assert(!labels.some(t=>/NaN|undefined|Infinity/.test(t)));
        for(const v of expected) assert(labels.includes(v),"Missing "+v);
        for(const v of absent) assert(!labels.includes(v),"Unexpected "+v);
    }
    draw();
    const keys=[1,2].map(i=>"ELECTRICAL MAIN BUS VOLTAGE:"+i);
    const volts=keys.map(k=>sim.get(k));
    keys.forEach(k=>sim.set(k,0));
    labels=[]; now+=100; p.Update();
    assert.equal(labels.length,0);
    keys.forEach((k,i)=>sim.set(k,volts[i]));
    draw();
}
check(1,["137","1020","850","DOWN","12340","12350","12360","1013 HPA","1002 HPA","01:01","STBY"]);
check(2,["AP","HDG","VS"],["ENGINE"]);
check(3,["NAV 1","NAV 2","FIX","3:02","121.500","112.75","0435"]);
sim.set("L:BSB_Q4_METRIC",1);
sim.set("L:BSB_Q4_LAMP_TEST",1);
sim.set("L:BSB_Q4_DH1",240);
check(1,["3761 M","TEST","DH 240"]);
sim.set("L:BSB_Q4_MDA1",1);
check(1,["MDA 240"],["DH 240"]);
sim.set("L:BSB_Q4_LAMP_TEST",0);
sim.set("PRESSURIZATION CABIN ALTITUDE",11000);
check(1,["CABIN ALT"]);
check(4,["12340","137","IAS","ALT"]);
const hud=new Panel();
hud.urlConfig={index:1};
hud.input(32,300,0);
check(4,[],["12340"]);
hud.input(32,300,0);
check(4,["12340"]);
sim.set("ELECTRICAL MAIN BUS VOLTAGE:1",17);
sim.set("L:BSB_Q4_SYS2",1);
sim.set("STALL WARNING",1);
check(1,["ELECTRICAL","12350","STALL"],["12340","1013 HPA"]);
sim.set("GPS IS ACTIVE WAY POINT",0);
check(3,["NO ACTIVE LEG","NAV 2"],["FIX","NAV 1"]);
for(const [page,title] of [[1,"FUEL  /  APU"],[2,"AIR  /  PRESS"],[3,"STATUS  /  TEST"]]) {
    sim.set("L:BSB_Q4_PAGE_SYS2",page); check(1,[title]);
}
const control=new Panel();
control.urlConfig={index:3};
control.input(200,40,0);
assert(!sim.has("L:BSB_Q4_PAGE1"));
control.input(480,40,0);
check(3,["POS 2","TAS KT"],["NAV 2"]);
control.input(480,40,0);
check(3,["FUEL 2","---"]);
sim.set("ENG FUEL FLOW PPH:1",500);
sim.set("FUEL TOTAL QUANTITY WEIGHT",2500);
check(3,["FUEL 2","5.0"]);
control.input(300,40,0);
check(3,["POS 2"]);
control.input(845,610,0); // left bus is off
control.input(672,610,-1);
control.input(745,655,1);
control.input(780,610,0);
control.input(721,744,0); // audio row, no swap
control.input(630,750,0);
control.input(690,781,0);
control.input(690,781,-1);
control.input(848,781,0); // bus 1 off
control.urlConfig.index=2;
control.input(174,209,0);
assert.deepEqual(events,["K:COM_RADIO_FRACT_INC","K:NAV2_RADIO_WHOLE_DEC","K:COM2_RADIO_SWAP","K:COM1_RECEIVE_SELECT","K:COPILOT_TRANSMITTER_SET","K:COM2_VOLUME_INC","K:AP_MASTER"]);
console.log("Q400 display, split bus, route, alert and power cycle checks passed.");
async function routeTests() {
    const orig="A      CYVR",dest="A      KSEA",fix="WCA    YVR";
    const plan={waypoints:[{icao:orig},{icao:dest}]};
    const route=new Route(async(name,arg,n)=>{
        switch(name) {
            case "GET_FLIGHTPLAN":return plan;
            case "SET_DEPARTURE_PROC_INDEX":plan.departureProcIndex=arg;return;
            case "SET_DEPARTURE_RUNWAY_INDEX":plan.departureRunwayIndex=arg;return;
            case "SET_ARRIVAL_PROC_INDEX":plan.arrivalProcIndex=arg;return;
            case "SET_APPROACH_INDEX":plan.approachIndex=arg;return;
            case "SET_APPROACH_TRANSITION_INDEX":plan.approachTransitionIndex=arg;return;
            case "SEARCH_BY_IDENT": return arg==="DUP"?["WCA    DUP","WUS    DUP"]:[orig,dest,fix];
            case "ADD_WAYPOINT": plan.waypoints.splice(n,0,{icao:arg});return;
            case "REMOVE_WAYPOINT": plan.waypoints.splice(arg,1);return;
            case "ACTIVATE_DIRECT_TO":plan.isDirectTo=true;return;
            case "CANCEL_DIRECT_TO":plan.isDirectTo=false;return;
            case "SET_ORIGIN":plan.waypoints[0]={icao:arg};return;
            case "SET_DESTINATION":plan.waypoints[plan.waypoints.length-1]={icao:arg};return;
            default:throw Error(name);
        }
    });
    const keys=async(...list)=>{for(const key of list) await route.key(1,key);};
    await keys("SYNC","DN",..."DUP","INS");
    assert.equal(route.sides[1].status,"DUPLICATE ID");
    await keys("CLR",..."YVR","INS");
    assert.equal(plan.waypoints.length,2);
    await keys("EXEC");
    assert.equal(route.legs[1].id,"YVR");
    await keys("DTO","EXEC"); assert(route.direct);
    await keys("CXL","EXEC"); assert(!route.direct);
    await route.key(2,"DN"); await route.key(2,"DEL");
    await keys("DEL","EXEC");assert.equal(plan.waypoints.length,2);
    await route.key(2,"EXEC");assert.equal(route.sides[2].status,"PLAN CHANGED");
    await keys(..."CYVR","TO","EXEC"); assert.equal(route.legs[1].icao,orig);
    await keys(..."KSEA","FROM","EXEC"); assert.equal(route.legs[0].icao,dest);
    route.press(1,360,294); route.press(1,30,118);
    assert.equal(route.sides[1].entry,"A");
    route.press(1,350,492);
    const airport={departures:[{name:"DEP1",runwayTransitions:[{name:"16L"}]}],
        arrivals:[{name:"ARR1"}],approaches:[{name:"ILS",transitions:[{name:"IAF"}]},{name:"RNAV"}]};
    for(const ident of ["KSEA","CYVR"]) route.receiveAirport({...airport,icaoStruct:{ident}});
    await keys("CLR","PROC","SID","SEL"); assert.equal(plan.departureProcIndex,undefined);
    await keys("EXEC","RWY","SEL","EXEC");
    assert.equal(plan.departureRunwayIndex,0);
    await keys("STAR","SEL","EXEC"); assert.equal(plan.arrivalProcIndex,0);
    await keys("APP","NEXT","SEL","EXEC"); assert.equal(plan.approachIndex,1);
    await keys("APP","SEL","EXEC","TRANS","SEL","EXEC");
    assert.equal(plan.approachTransitionIndex,0);
    await keys("APP","DROP","EXEC"); assert.equal(plan.approachIndex,-1);
    plan.activeWaypointIndex=0;
    plan.waypoints[0].cumulativeDistanceInFP=0;
    plan.waypoints[1].cumulativeDistanceInFP=8;
    await keys("FPL","SYNC","VNAV",..."3000","ALT","EXEC");
    const vars={"GPS IS ACTIVE WAY POINT":1,"GPS WP NEXT ID":"KSEA","INDICATED ALTITUDE":6000,
        "GPS WP DISTANCE":2,"GPS GROUND SPEED":120};
    const read=k=>vars[k];
    const path=route.guidance(read);
    assert.equal(path.nm,10); assert.equal(path.vs,-600); assert(Math.abs(path.tod-.58)<.02);
    route.path=path;
    const sent=[];
    const transfer=()=>route.loadVerticalSpeed(read,(...args)=>sent.push(args));
    await assert.rejects(transfer,/CHECK AP MODE/);
    vars["AUTOPILOT MASTER"]=1; vars["AUTOPILOT VERTICAL HOLD"]=1;
    await assert.rejects(transfer,/CHECK ALT SEL/);
    vars["AUTOPILOT ALTITUDE LOCK VAR"]=3000;
    vars["AUTOPILOT APPROACH HOLD"]=1; await assert.rejects(transfer,/CHECK AP MODE/);
    vars["AUTOPILOT APPROACH HOLD"]=0; vars["SIM ON GROUND"]=1;
    await assert.rejects(transfer,/CHECK AP MODE/);
    vars["SIM ON GROUND"]=0;
    await transfer();
    assert.deepEqual(sent,[["K:AP_VS_VAR_SET_ENGLISH","feet per minute",-600]]);
    for(const [k,v] of Object.entries(vars)) sim.set(k,v);
    sim.set("STALL WARNING",0);
    sim.set("AUTOPILOT VERTICAL HOLD VAR",0);
    await keys("CPL");
    assert.equal(route.coupled.mode,"ARM");
    vars["GPS WP DISTANCE"]=1.35;
    vars["AUTOPILOT VERTICAL HOLD VAR"]=0;
    route.path=route.guidance(read);
    route.track(now+1100,read,(...args)=>sent.push(args));
    assert.equal(sent.at(-1)[2],-700);
    vars["AUTOPILOT VERTICAL HOLD VAR"]=-400;
    route.track(now+2200,read,()=>assert.fail());
    assert(!route.coupled);
    await keys("CPL");
    vars["AUTOPILOT APPROACH HOLD"]=1;
    route.track(now+10,read,()=>assert.fail());
    assert(!route.coupled);
    vars["AUTOPILOT APPROACH HOLD"]=0;
    await keys("HOLD","9","0","START");
    assert.equal(route.hold.phase,"TURN OUT");
    vars["PLANE HEADING DEGREES MAGNETIC"]=270;
    route.holdStep(k=>vars[k]||0);
    assert.equal(route.hold.phase,"OUT");
    vars["E:ABSOLUTE TIME"]=61;
    route.holdStep(k=>vars[k]||0);
    assert.equal(route.hold.phase,"TURN IN");
    await keys("LEAVE");
    vars["PLANE HEADING DEGREES MAGNETIC"]=90;
    for(let i=0;i<2;i++) route.holdStep(k=>vars[k]||0);
    assert(!route.hold);
    await keys("VNAV","+");assert.equal(route.angle,3.1);
    vars["GPS GROUND SPEED"]=0; assert.equal(route.guidance(read),null);
    vars["GPS GROUND SPEED"]=120; vars["GPS WP NEXT ID"]="OTHER"; assert.equal(route.guidance(read),null);
    await keys(..."26000","ALT");assert.equal(route.sides[1].status,"ALT 0-25000 FT");
    plan.waypoints.reverse(); await keys("SYNC");assert.equal(route.constraints.size,0);
    plan.waypoints=[{icao:orig},{icao:fix},{icao:dest}];
    route.receiveIntersection({icao:fix,routes:[{name:"V1",nextIcaoStruct:{type:"W",region:"CA",ident:"MID"}}]});
    route.receiveIntersection({icao:"WCA    MID",routes:[{name:"V1",nextIcao:"WCA    END",prevIcao:fix}]});
    route.sides[1].index=1;
    await keys("CLR","SYNC","AWY","V","1","VIA","E","N","D","EXIT");
    assert.equal(plan.waypoints.length,3);
    await keys("EXEC");
    assert.equal(route.sides[1].status,"AWY INSERTED");
    assert.equal(route.legs[3].id,"END");
    assert.equal((await route.airway("WCA    MID","V1","YVR",true))[0],fix);
    console.log("Q400 timed hold, airway readback and VNAV coupling checks passed.");
    console.log("Q400 procedure, transition, route conflict and advisory VNAV checks passed.");
}
routeTests().catch(e=>{console.error(e);process.exitCode=1;});
function systemTests() {
    const sys=new Systems(), outputs=[];
    const vars={"ELECTRICAL MAIN BUS VOLTAGE:1":28,"ELECTRICAL MAIN BUS VOLTAGE:2":28,
        "GENERAL ENG COMBUSTION:1":1,"L:BSB_Q4_XFER":1,
        "FUEL TANK LEFT MAIN QUANTITY":500,"FUEL TANK RIGHT MAIN QUANTITY":200,
        "FUEL TANK RIGHT MAIN CAPACITY":874,"FUEL TANK LEFT MAIN CAPACITY":874};
    function tick(t) {
        vars["E:ABSOLUTE TIME"]=t;
        outputs.length=0;
        sys.update(t*1000,k=>vars[k]??0,(k,u,v)=>{if(k.startsWith("K:")) outputs.push([k,v]); else vars[k]=v;});
        return outputs.filter(e=>e[0]==="K:ELECTRICAL_CIRCUIT_TOGGLE").map(e=>e[1]);
    }
    assert.deepEqual(tick(1),[30]);
    vars["CIRCUIT SWITCH ON:30"]=1;
    assert.deepEqual(tick(2),[]);
    vars["L:BSB_Q4_XFER"]=-1;
    assert.deepEqual(tick(3),[30]);
    vars["CIRCUIT SWITCH ON:30"]=0;
    assert.deepEqual(tick(4),[29]);
    vars["CIRCUIT SWITCH ON:29"]=1; vars["FUEL TANK LEFT MAIN QUANTITY"]=874;
    assert.deepEqual(tick(5),[29]); assert.equal(vars["L:BSB_Q4_XFER"],0);
    assert.equal(vars["L:BSB_Q4_PACK_ON1"],1); assert(sys.temp[0]<20);
    vars["L:BSB_Q4_XFER"]=-1; vars["FUEL TANK LEFT MAIN QUANTITY"]=350;
    vars["ELECTRICAL MAIN BUS VOLTAGE:1"]=0;
    assert.deepEqual(tick(6),[29]);assert.equal(vars["L:BSB_Q4_PACK_ON1"],0);
    assert.equal(sys.records.length,5);
    assert.equal(vars["L:BSB_Q4_CHIME"],1);
    vars["ENG FIRE:1"]=1; vars["L:BSB_Q4_RADIO1_MASK"]=1;
    vars["L:BSB_Q4_XFER"]=1;
    tick(7);
    assert.equal(vars["L:BSB_Q4_OXYGEN_PSI"],1799.75);
    assert.equal(vars["L:BSB_Q4_XFER"],0);
    assert.equal(vars["L:BSB_Q4_BELL"],1);
    vars["L:BSB_Q4_WARN_ACK"]=1;
    tick(8);
    assert.equal(vars["L:BSB_Q4_BELL"],0);
    assert(sys.WARN.active.includes("FIRE 1"));
    vars["ENG FIRE:2"]=1; tick(9);
    assert.equal(vars["L:BSB_Q4_BELL"],1);
    vars["STALL WARNING"]=1; tick(10);
    assert.equal(vars["L:BSB_Q4_HORN"],1);
    assert.equal(vars["L:BSB_Q4_BELL"],0);
    vars["ELECTRICAL MAIN BUS VOLTAGE:2"]=0; tick(11);
    assert.equal(vars["L:BSB_Q4_HORN"],0);
    console.log("Q400 fire, acknowledgement, mask and audio priority checks passed.");
    console.log("Q400 transfer, recorder and environmental checks passed.");
}
systemTests();
function radarTests() {
    const calls=[], handlers={};
    let Radar,ready,frames=0;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,
        "../PackageSources/html_ui/Pages/VCockpit/Instruments/BSBQ400/Panel.js"),"utf8")+"\nexpose(Q400Weather);",{
        BaseInstrument:class {},registerInstrument(){},expose:cls=>Radar=cls,
        performance:{now:()=>100},Image:class {set src(url){this.onload();}},
        RegisterViewListener:(name,callback)=>{
            ready=callback;
            return {on:(k,v)=>handlers[k]=v,off:k=>delete handlers[k],trigger(){}};
        },
        EWeatherRadar:{HORIZONTAL:1},Coherent:{call:(...a)=>calls.push(a)}
    });
    const radar=new Radar(1),ctx=new Proxy({drawImage(){frames++;}},{get:(o,k)=>o[k]||(()=>{})});
    const draw=(time,range=10)=>radar.draw(ctx,time,()=>45,range,0,0);
    assert.equal(draw(0),"WX WAIT");
    ready(); handlers.MapBinded({friendlyName:radar.name},99);
    draw(50);
    assert.equal(calls.at(-1)[3],18520);
    handlers.MapUpdated(98,"wrong");
    assert.equal(draw(100),"WX WAIT");
    handlers.MapUpdated(99,"rain");
    assert.equal(draw(150),"WX");
    assert.equal(draw(3200),"WX WAIT");
    assert.equal(draw(3300,20),"WX WAIT");
    assert.equal(draw(12000,20),"WX FAIL");
    assert.equal(frames,1);
    assert(!handlers.MapUpdated);
    console.log("Q400 radar binding, range, stale image and shutdown checks passed.");
}
radarTests();
async function profileTests() {
    const plan={activeWaypointIndex:0,waypoints:["A1","B2","C3"].map((ident,i)=>({ident,cumulativeDistanceInFP:i*10}))};
    const r=new Route(async()=>plan);
    await r.read();
    const vars={"AUTOPILOT MASTER":1,"AUTOPILOT VERTICAL HOLD":1,"AUTOPILOT VERTICAL HOLD VAR":0,
        "AUTOPILOT ALTITUDE LOCK VAR":2000,"GPS WP NEXT ID":"A1","GPS IS ACTIVE WAY POINT":1,
        "GPS WP DISTANCE":9,"GPS GROUND SPEED":120,"INDICATED ALTITUDE":8000};
    const read=k=>vars[k]??0,commands=[];
    const step=t=>{
        r.path=r.guidance(read);
        r.track(t,read,(k,u,v)=>{commands.push(v);vars["AUTOPILOT VERTICAL HOLD VAR"]=v;});
    };
    r.constraints.set(0,5000);
    r.constraints.set(1,6000);
    r.constraints.set(2,2000);
    assert.throws(()=>r.clearance(r.guidance(read),read),/ALT SEL/);
    r.constraints.set(1,3500);
    r.coupled={...r.clearance(r.guidance(read),read),last:0,next:0,signature:r.signature()};
    step(1);
    assert(commands[0]<0);
    vars["GPS WP DISTANCE"]=.01;
    vars["INDICATED ALTITUDE"]=5010;
    step(1100);
    assert.equal(commands.at(-1),0);
    assert.equal(r.coupled.mode,"LVL");
    vars["GPS WP NEXT ID"]="B2";
    vars["GPS WP DISTANCE"]=4;
    step(2200);
    assert.equal(r.coupled.steps.length,2);
    assert(commands.at(-1)<0);
    // GPS has advanced but GET_FLIGHTPLAN can lag for several seconds.
    vars["AUTOPILOT VERTICAL HOLD VAR"]=commands.at(-1);
    step(2400); step(2700); step(3250);
    assert.equal(r.coupled.steps.length,2);
    plan.activeWaypointIndex=1; await r.read();
    vars["GPS WP NEXT ID"]="C3";vars["INDICATED ALTITUDE"]=3500;
    step(3300);
    assert.equal(r.coupled.steps.length,1);
    vars["AUTOPILOT ALTITUDE LOCK VAR"]=1800;
    step(4400);
    assert(!r.coupled);
    console.log("Q400 VNAV sequence, clearance, level-off and reversal checks passed.");
}
profileTests().catch(e=>{console.error(e);process.exitCode=1;});

// Exercise the controller against a first-order VS response and delayed plan updates.
// This fixture tests guidance logic only. It does not model aircraft aerodynamics.
async function profileRun(gs,lag,climb) {
 const plan={activeWaypointIndex:0,waypoints:["A1","B2","C3"].map((ident,i)=>({ident,cumulativeDistanceInFP:i*12}))};
 const r=new Route(async()=>plan);
 await r.read();
 const heights=climb?[4000,6000,9000]:[6000,4000,2000];
 heights.forEach((h,i)=>r.constraints.set(i,h));
 const vars={"AUTOPILOT MASTER":1,"AUTOPILOT VERTICAL HOLD":1,"AUTOPILOT VERTICAL HOLD VAR":0,
        "AUTOPILOT ALTITUDE LOCK VAR":heights[2],"GPS WP NEXT ID":"A1","GPS IS ACTIVE WAY POINT":1,
        "GPS WP DISTANCE":12,"GPS GROUND SPEED":gs,"INDICATED ALTITUDE":climb?2000:9000};
 const read=k=>vars[k]??0;
 r.coupled={...r.clearance(r.guidance(read),read),last:0,next:0,signature:r.signature()};
 let vs=0,i=0,errors=[],max=0;
 for(let t=0;t<2000;t++) {
   vars["GPS GROUND SPEED"]=gs+10*Math.sin(t/25);
   r.path=r.guidance(read);
   r.track(t*1000,read,(k,u,v)=>{max=Math.max(max,Math.abs(v));vars["AUTOPILOT VERTICAL HOLD VAR"]=v;});
   if(!r.coupled)break;
   vs+=(vars["AUTOPILOT VERTICAL HOLD VAR"]-vs)/lag;
   vars["INDICATED ALTITUDE"]+=vs/60;
   vars["GPS WP DISTANCE"]-=vars["GPS GROUND SPEED"]/3600;
   if(vars["GPS WP DISTANCE"]<=0){
     errors.push(Math.round(vars["INDICATED ALTITUDE"]-heights[i]));
     i++;
     vars["GPS WP NEXT ID"]=plan.waypoints[i]?.ident;
     vars["GPS WP DISTANCE"]+=12;
     plan.activeWaypointIndex=i;
   }
   if(t%5===0)await r.read();
 }
 assert.equal(errors.length,2);
 assert(errors.every(e=>Math.abs(e)<75));
 assert(max>0 && max<=2500);
 assert.equal(r.sides[1].status,"CHECK ALT CAP");
 assert(Math.abs(vars["INDICATED ALTITUDE"]-heights[2])<75);
}
(async()=>{for(const gs of [120,180,240])for(const lag of [2,5])for(const up of [false,true])await profileRun(gs,lag,up)
 console.log("Q400 12 variable-speed VNAV profile simulations passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
async function dispatchTests() {
    const waypoints=[];
    const route=new Route(async(key,arg,n)=>{
        switch(key) {
            case "GET_FLIGHTPLAN":return {waypoints};
            case "SEARCH_BY_IDENT":return arg==="DUP"?["WUS    DUP","WCA    DUP"]:[(arg.length===4?"A      ":"WCA    ")+arg];
            case "SET_ORIGIN": case "SET_DESTINATION":waypoints.push({icao:arg});break;
            case "ADD_WAYPOINT":waypoints.splice(n,0,{icao:arg});break;
            default:assert.fail(key);
        }
    });
    const request={kind:"sync-ofp",time:Date.now(),origin:"CYVR",destination:"KSEA",fixes:["DUP"]};
    const read=k=>k==="ELECTRICAL MAIN BUS VOLTAGE:1"?28:["SIM ON GROUND","BRAKE PARKING POSITION"].includes(k)?1:0;
    await assert.rejects(route.importDispatch(request,()=>0),/Park/);
    await assert.rejects(route.importDispatch(request,read),/Resolve/);
    assert.equal(waypoints.length,0);
    request.fixes=["CYVR","YVR","TOD","KSEA"];
    await route.importDispatch(request,read);
    await route.importDispatch(request,read);
    assert.equal(waypoints.length,3);
    assert.equal(route.legs[1].id,"YVR");
    request.destination="KPDX";
    await assert.rejects(route.importDispatch(request,read),/retained/);
    console.log("Q400 flyPad dispatch preflight, ambiguous fix and route readback checks passed.");
}
dispatchTests().catch(e=>{console.error(e);process.exitCode=1;});
