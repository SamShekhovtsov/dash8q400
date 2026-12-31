// Exercise the actual gauge with simulator inputs and a recording canvas.
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
let Panel, now = 0, labels = [];
const sim = new Map([
    ["ELECTRICAL MAIN BUS VOLTAGE:1",28],["AIRSPEED INDICATED",137],
    ["GPS WP NEXT ID","FIX"],["PROP RPM:1",1020],["PROP RPM:2",850],
    ["GEAR TOTAL PCT EXTENDED",100],["INDICATED ALTITUDE",12340]
]);
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,
    "../PackageSources/html_ui/Pages/VCockpit/Instruments/BSBQ400/Panel.js"),"utf8"), {
    BaseInstrument: class {Update() {}},
    performance: {now:()=>now},
    registerInstrument: (_,cls)=>Panel=cls,
    SimVar: {GetSimVarValue:key=>sim.get(key) ?? 0}
});
const ctx = new Proxy({fillText:t=>labels.push(t)}, {get:(o,k)=>o[k]||(()=>{})});
for(const [index, expected] of [[1,["137","1020","850","DOWN"]],[2,["ENGINE"]],[3,["FIX"]],[4,["12340"]]]) {
    const p = new Panel();
    p.urlConfig = {index};
    p.ctx = ctx;
    labels = [];
    p.Update();
    for (const value of expected) assert(labels.includes(value), value);
    assert(!labels.includes("NaN"));
    sim.set("ELECTRICAL MAIN BUS VOLTAGE:1",0);
    now += 100;
    labels = [];
    p.Update();
    assert.equal(labels.length,0);
    sim.set("ELECTRICAL MAIN BUS VOLTAGE:1",28);
    now += 100;
    p.Update();
    assert(labels.length>0);
}
console.log("Four Q400 panel sheets passed display and power cycle checks.");
