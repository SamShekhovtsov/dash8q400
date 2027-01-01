// Exercise the packaged instrument with independent buses and simulator inputs.
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const events=[];
let Panel, now = 0, labels = [];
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
    "../PackageSources/html_ui/Pages/VCockpit/Instruments/BSBQ400/Panel.js"),"utf8"), {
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
control.urlConfig.index=2;
control.input(174,209,0);
assert.deepEqual(events,["K:COM_RADIO_FRACT_INC","K:NAV2_RADIO_WHOLE_DEC","K:COM2_RADIO_SWAP","K:AP_MASTER"]);
console.log("Q400 display, split bus, route, alert and power cycle checks passed.");
