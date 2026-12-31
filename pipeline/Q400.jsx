import { App, AppView, Efb, AppBootMode, AppSuspendMode } from "efb-api";
import { FSComponent, Subject } from "@microsoft/msfs-sdk";

class Q400View extends AppView {
    constructor(props) {
        super(props);
        this.data = Subject.create("");
        this.tasks = [
            ["Electrical power", () => this.read("ELECTRICAL MAIN BUS VOLTAGE:1","volts") >= 20],
            ["Both engines running", () => [1,2].every(i => this.read("GENERAL ENG COMBUSTION:"+i,"bool"))],
            ["Generators online", () => [1,2].every(i => this.read("GENERAL ENG GENERATOR ACTIVE:"+i,"bool"))],
            ["Takeoff flaps selected", () => [1,2,3].includes(this.read("FLAPS HANDLE INDEX","number"))],
            ["Parking brake released", () => !this.read("BRAKE PARKING POSITION","bool")],
            ["Landing gear down", () => this.read("GEAR TOTAL PCT EXTENDED","percent") >= 99]
        ];
    }
    read(key,unit) { return SimVar.GetSimVarValue(key,unit); }
    refresh() {
        const lbs = key => Math.round(this.read(key,"pounds"));
        const gross = lbs("TOTAL WEIGHT"), fuel = lbs("FUEL TOTAL QUANTITY WEIGHT");
        const flow = [1,2].reduce((sum,i)=>sum+this.read("ENG FUEL FLOW PPH:"+i,"pounds per hour"),0);
        const hours = flow>10 ? (fuel/flow).toFixed(1)+" h at current flow" : "—";
        const rows = ["MASS AND FUEL", "Gross     "+gross+" lb", "Zero fuel "+(gross-fuel)+" lb",
            "Fuel      "+fuel+" lb", "Flow      "+Math.round(flow)+" lb/h", "Endurance "+hours,
            "", "LIVE CONFIGURATION", ...this.tasks.map(([label,ok])=>(ok()?"✓  ":"–  ")+label)];
        this.data.set(rows.join("\n"));
    }
    onResume() {
        clearInterval(this.timer);
        this.refresh();
        this.timer=setInterval(()=>this.refresh(),1000);
    }
    onOpen() { this.onResume(); }
    onPause() { clearInterval(this.timer); }
    onClose() { this.onPause(); }
    destroy() { this.onPause(); super.destroy(); }
    render() {
        return <div style="background:#102439;color:#effaff;height:100%;padding:5%;overflow:auto;">
            <h1 style="color:#61d7ff;font-size:32px;">Q400 · Flight desk</h1>
            <pre style="font-size:23px;line-height:1.5">{this.data}</pre>
        </div>;
    }
}
class Q400 extends App {
    get name() { return "Q400"; }
    get icon() { return "coui://html_ui/efb_ui/efb_apps/Q400/icon.svg"; }
    get compatibleAircraftModels() { return ["DH8D"]; }
    render() { return <Q400View bus={this.bus}/>; }
}
Q400.prototype.BootMode = AppBootMode.COLD;
Q400.prototype.SuspendMode = AppSuspendMode.SLEEP;
Efb.use(Q400);
