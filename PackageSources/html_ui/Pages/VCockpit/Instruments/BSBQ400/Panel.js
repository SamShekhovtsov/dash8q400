// Only the primary atlas owns shared systems. All displays read their state.
class Q400Systems {
    constructor() {
        this.time=null;
        this.temp=[20,20];
        this.elapsed=[0,0];
        this.resets=[0,0];
        this.records=[];
    }
    update(now,read,write) {
        if(now<this.next) return;
        this.next=now+500;
        const clock=read("E:ABSOLUTE TIME","seconds");
        const dt=this.time===null?0:Math.max(0,Math.min(2,clock-this.time));
        this.time=clock;
        const local=k=>read("L:BSB_Q4_"+k,"number");
        const put=(k,v)=>write("L:BSB_Q4_"+k,"number",v);
        const bus=i=>read("ELECTRICAL MAIN BUS VOLTAGE:"+i,"volts")>=18;
        const qty=side=>read("FUEL TANK "+side+" MAIN QUANTITY","gallons");
        const cap=side=>read("FUEL TANK "+side+" MAIN CAPACITY","gallons");
        const powered=bus(1)||bus(2), airborne=!read("SIM ON GROUND","bool");
        const high=read("PRESSURIZATION CABIN ALTITUDE","feet")>10000;
        const stall=local("STALL_TEST")||read("STALL WARNING","bool");
        const gear=local("GEAR_TEST") || (airborne && read("GEAR WARNING","bool") && !local("GEAR_MUTE"));
        const fire=[1,2].filter(i=>read("ENG FIRE:"+i,"bool"));
        const warnings=[...fire.map(i=>"FIRE "+i),local("FIRE_TEST")&&"FIRE TEST",
            local("BAG_TEST")&&"BAG FIRE",stall&&"STALL",high&&"CAB ALT",gear&&"GEAR",
            local("TO_TEST")&&"CONFIG"].filter(Boolean);
        // Estimated crew bottle pressure. Mask selectors draw independently,
        // including while the main buses are unpowered.
        const masks=[1,2].filter(i=>local("RADIO"+i+"_MASK")).length;
        this.oxygen=Math.max(0,(this.oxygen??(local("OXY_INIT")?local("OXYGEN_PSI"):1800))-dt*masks*.25);
        if(!local("OXY_INIT")) put("OXY_INIT",1);
        put("OXYGEN_PSI",this.oxygen);
        const cautions=[!bus(1)&&"DC BUS 1",!bus(2)&&"DC BUS 2",
            read("STRUCTURAL ICE PCT","percent")>1&&"ICE",
            masks && this.oxygen<300 && "OXY LOW",local("FDR_OFF")&&"FDR OFF",
            ...[1,2].map(i=>local("BOTTLE"+i)&&"BTL "+i+" USED")].filter(Boolean);
        for(const [level,list] of [["WARN",warnings],["CAUT",cautions]]) {
            const ack=local(level+"_ACK"), old=this[level];
            const fresh=powered && list.some(k=>!old?.active.includes(k));
            const latched=powered && list.length && (fresh || (old?.latched && old.ack===ack));
            this[level]={active:powered?list:[],ack,latched:!!latched};
            put("MASTER_"+level,latched?1:0);
            if(level==="CAUT" && fresh) this.chimeEnd=clock+1;
        }
        const urgent=stall || gear;
        put("HORN",powered && urgent?1:0);
        put("BELL",!urgent && this.WARN.latched?1:0);
        put("CHIME",!urgent && !this.WARN.latched && this.CAUT.latched && clock<this.chimeEnd?1:0);
        const dir=local("XFER");
        const from=dir<0?"RIGHT":"LEFT", to=dir<0?"LEFT":"RIGHT";
        const enabled=!fire.length && dir!==0 && bus(dir<0?1:2) && qty(from)>3 && cap(to)>qty(to)+.05;
        const pumps=[29,30].map(n=>!!read("CIRCUIT SWITCH ON:"+n,"bool"));
        // Switch off the opposing pump and wait for readback before reversing.
        const desired=enabled?(dir<0?0:1):-1;
        for(let j=0;j<2;j++) {
            if(pumps[j] && j!==desired) write("K:ELECTRICAL_CIRCUIT_TOGGLE","number",29+j);
        }
        if(enabled && !pumps[0] && !pumps[1]) {
            write("K:SET_FUEL_TRANSFER_CUSTOM","number",1);
            write("K:ELECTRICAL_CIRCUIT_TOGGLE","number",29+desired);
        }
        if(dir && !enabled) put("XFER",0);
        const ambient=read("AMBIENT TEMPERATURE","celsius");
        const apu=read("APU PCT RPM","percent")>95 && read("APU BLEED PRESSURE RECEIVED BY ENGINE:1","psi")>0;
        const air=[1,2].map(i=>bus(i) && !local("PACK_OFF"+i) && (apu ||
            (!fire.includes(i) && !local("BLEED_CLOSED"+i) && read("BLEED AIR SOURCE CONTROL","Enum")!==1 &&
            read("GENERAL ENG COMBUSTION:"+i,"bool"))));
        const packs=air.filter(Boolean).length;
        for(let j=0;j<2;j++) {
            const i=j+1, reset=local("CLOCK_RESET"+i);
            if(this.resets[j]!==reset) this.elapsed[j]=0;
            else if(bus(i) && local("CLOCK_RUN"+i)) this.elapsed[j]+=dt;
            this.resets[j]=reset;
            const target=packs?18+local(j?"CAB_TEMP":"FLT_TEMP"):ambient;
            const seconds=packs?(local("RECIRC")?100:150)/packs:local("VENT")?180:900;
            this.temp[j]+=(target-this.temp[j])*(1-Math.exp(-dt/seconds));
            put("PACK_ON"+i,air[j]?1:0);
        }
        put("DUCT",this.temp[local("DUCT_SEL")===1?1:0]);
        if(bus(1) && !local("FDR_OFF") && this.lastRecord!==Math.floor(clock)) {
            this.lastRecord=Math.floor(clock);
            this.records.push([clock,read("INDICATED ALTITUDE","feet"),read("AIRSPEED INDICATED","knots"),
                read("PLANE BANK DEGREES","degrees"),read("VERTICAL SPEED","feet per minute")]);
            if(this.records.length>600) this.records.shift();
        }
    }
}
// Both CDUs share one simulator route. Each side retains its own cursor and pending edit.
class Q400Route {
    constructor(call) {
        this.call=call;
        this.legs=[];
        this.intersections=new Map();
        this.airports=new Map();
        this.constraints=new Map();
        this.angle=3;
        this.plan={};
        this.sides=[null,...[1,2].map(()=>({index:0,entry:"",status:"",pending:null}))];
        this.busy=false;
        this.ready=false;
    }
    async importDispatch(req,read) {
        const ground=()=>read("SIM ON GROUND","bool") && read("BRAKE PARKING POSITION","bool") &&
            read("GPS GROUND SPEED","knots")<.5 && !read("AUTOPILOT MASTER","bool") &&
            [1,2].some(i=>read("ELECTRICAL MAIN BUS VOLTAGE:"+i,"volts")>=18);
        if(!ground() || this.hold || this.coupled) throw Error("Park and release guidance before import");
        if(req.kind!=="sync-ofp" || ![req.origin,req.destination].every(x=>/^[A-Z0-9]{3,4}$/.test(x)) ||
           !Array.isArray(req.fixes) || req.fixes.length>150) throw Error("Check SimBrief navlog");
        const fixes=req.fixes.filter(x=>![req.origin,req.destination,"TOC","TOD","T/C","T/D"].includes(x));
        const ids=[req.origin,...fixes,req.destination];
        await this.read();
        const same=()=>this.legs.length===ids.length && this.legs.every((l,i)=>l.id===ids[i]);
        if(this.direct) throw Error("Cancel direct-to before sync");
        if(same()) return;
        if(this.legs.length && !(this.legs.length===2 && this.legs[0].id===req.origin &&
            this.legs[1].id===req.destination)) throw Error("Existing route retained. Check flight plan.");
        const signature=this.signature(), resolved=[];
        for(const [i,id] of ids.entries()) {
            if(!/^[A-Z0-9]{1,7}$/.test(id)) throw Error("Unsupported fix "+id);
            const airport=i===0 || i===ids.length-1;
            const matches=[...new Set((await this.call("SEARCH_BY_IDENT",id,0,100))
                .filter(x=>x.slice(7).trim()===id && (airport?x[0]==="A":x[0]!=="A")))];
            if(matches.length!==1) throw Error("Resolve "+id+" manually");
            resolved.push(matches[0]);
        }
        await this.read();
        if(signature!==this.signature() || this.direct) throw Error("Plan changed during import");
        const expected=this.legs.map(l=>l.icao.trimEnd());
        const apply=async(command,index,at)=>{
            if(!ground() || Date.now()-req.time>55000 || this.direct) throw Error("Sync stopped. Check route.");
            expected.splice(at,0,resolved[index].trimEnd());
            this.ready=false;
            if(command==="ADD_WAYPOINT") await this.call(command,resolved[index],at,true);
            else await this.call(command,resolved[index],true);
            await this.read();
            if(expected.length!==this.legs.length || this.legs.some((l,i)=>l.icao.trimEnd()!==expected[i]))
                throw Error("Route readback mismatch. Check partial import.");
        };
        if(!this.legs.length) {
            await apply("SET_ORIGIN",0,0);
            await apply("SET_DESTINATION",ids.length-1,1);
        }
        for(let i=1;i<ids.length-1;i++) await apply("ADD_WAYPOINT",i,i);
        if(!same()) throw Error("Check imported route");
    }
    flyPad(read) {
        if(typeof GetStoredData!=="function" || typeof SetStoredData!=="function") return;
        const prefix="BSB_DH8D_UNS1_V1_", time=Date.now();
        if(!this.session) this.session=time.toString(36)+"-"+Math.random().toString(36).slice(2);
        const session=this.session;
        const publish=(key,data)=>SetStoredData(prefix+key,JSON.stringify({session,time,...data}));
        publish("HEARTBEAT",{busy:this.busy,navSource:"MSFS"});
        if(this.ready) publish("STATE",{origin:this.legs[0]?.id||"",destination:this.legs[this.legs.length-1]?.id||"",
            originRunway:"",destinationRunway:"",sid:"",star:"",approach:"",waypoints:this.legs.map(l=>l.id),
            activeIdent:read("GPS WP NEXT ID","string"),isDirectTo:this.direct,cruiseAltFt:null,
            vnavTargetAltFt:this.path?.target??null,vnavTodNm:this.path?.tod??null,
            navSource:"MSFS",navCycle:"",navRevision:"",dispatchId:"",units:"imperial"});
        if(this.busy) return;
        let req;
        try { req=JSON.parse(GetStoredData(prefix+"REQUEST")||"null"); } catch { return; }
        if(!req?.id || req.session!==session || !Number.isFinite(req.time) ||
           Math.abs(time-req.time)>5000 || req.id===this.lastRequest) return;
        this.lastRequest=req.id;
        this.busy=true;
        const reply=(state,message)=>publish("ACK",{id:req.id,state,message,
            warnings:["Confirm SID, STAR and approach separately"]});
        this.importDispatch(req,read).then(()=>reply("loaded","Q400 enroute flight plan verified"),
            e=>reply("error",String(e.message))).finally(()=>{this.busy=false;});
    }
    async read() {
        const plan=await this.call("GET_FLIGHTPLAN");
        if(!plan || !Array.isArray(plan.waypoints)) throw Error("NO PLAN DATA");
        const previous=this.signature();
        this.plan={...plan};
        this.legs=plan.waypoints.map(w=>({along:w.cumulativeDistanceInFP,icao:w.icao||"",id:w.ident||String(w.icao||"").slice(7).trim()||"USER"}));
        if(previous!==this.signature()) this.constraints.clear();
        this.active=plan.activeWaypointIndex;
        this.direct=!!plan.isDirectTo;
        this.ready=true;
        for(const s of this.sides.slice(1)) s.index=Math.min(s.index,Math.max(0,this.legs.length-1));
    }
    signature() {
        return JSON.stringify([this.legs, ...["departure","arrival","approach"].flatMap(k=>
            ["ProcIndex","Index","RunwayIndex","EnRouteTransitionIndex","TransitionIndex"].map(a=>this.plan[k+a]))]);
    }
    async airport(icao) {
        if(!icao || icao[0]!=="A") throw Error("NO AIRPORT");
        const ident=icao.slice(7).trim();
        if(this.airports.has(ident)) return this.airports.get(ident);
        const request={__Type:"JS_ICAO",type:"A",region:icao.slice(1,3).trim(),airport:"",ident};
        const accepted=await this.call("LOAD_AIRPORT_FROM_STRUCT",request,127);
        if(accepted===false) throw Error("NO AIRPORT DATA");
        for(let i=0;i<50;i++) {
            if(this.airports.has(ident)) return this.airports.get(ident);
            await new Promise(resolve=>setTimeout(resolve,100));
        }
        throw Error("NAV DATA TIMEOUT");
    }
    receiveAirport(data) {
        const ident=data?.icaoStruct?.ident||data?.icao?.slice(7).trim();
        if(ident && Array.isArray(data.departures) && Array.isArray(data.arrivals) &&
           Array.isArray(data.approaches)) this.airports.set(ident,data);
    }
    async procedure(s,key) {
        if(["SID","STAR","APP"].includes(key)) {
            const airport=await this.airport(this.legs[key==="SID"?0:this.legs.length-1]?.icao);
            const [list,command,field]={
                SID:[airport.departures,"SET_DEPARTURE_PROC_INDEX","departureProcIndex"],
                STAR:[airport.arrivals,"SET_ARRIVAL_PROC_INDEX","arrivalProcIndex"],
                APP:[airport.approaches,"SET_APPROACH_INDEX","approachIndex"]
            }[key];
            s.base={key,list,command,field,signature:this.signature()};
            s.menu=s.base;
        } else {
            const base=s.base;
            if(!base || base.signature!==this.signature()) throw Error("SELECT PROC");
            const proc=base.list[this.plan[base.field]];
            if(!proc) throw Error("EXEC PROC FIRST");
            const rw=key==="RWY", app=base.key==="APP", dep=base.key==="SID";
            if(app && rw) throw Error("RWY IN APP");
            const list=rw?proc.runwayTransitions:app?proc.transitions:proc.enRouteTransitions;
            const prefix=dep?"DEPARTURE":"ARRIVAL";
            const command=app?"SET_APPROACH_TRANSITION_INDEX":"SET_"+prefix+(rw?"_RUNWAY_INDEX":"_ENROUTE_TRANSITION_INDEX");
            const field=app?"approachTransitionIndex":(dep?"departure":"arrival")+(rw?"RunwayIndex":"EnRouteTransitionIndex");
            s.menu={key,list:list||[],command,field,signature:this.signature()};
        }
        s.choice=0;
        if(!s.menu.list.length) { s.menu=null; throw Error("NONE AVAILABLE"); }
    }
    procedureName(item) {
        return item?.name||item?.runway||item?.legs?.[0]?.fixIcao?.slice(7).trim()||"UNNAMED";
    }
    receiveIntersection(data) {
        const key=this.icao(data?.icaoStruct||data?.icao);
        if(key && Array.isArray(data.routes)) this.intersections.set(key,data.routes);
    }
    icao(v) {
        if(typeof v==="string") return v.trimEnd();
        if(!v?.ident || !v.type) return "";
        return v.type+(v.region||"").padEnd(2)+(v.airport||"").padEnd(4)+v.ident;
    }
    async airway(entry,name,exit,reverse) {
        const visited=new Set([entry]), fixes=[];
        let key=entry;
        for(let step=0;step<50;step++) {
            if(!this.intersections.has(key)) {
                const ok=await this.call("LOAD_INTERSECTION_FROM_STRUCT",{__Type:"JS_ICAO",type:key[0],
                    region:key.slice(1,3).trim(),airport:key.slice(3,7).trim(),ident:key.slice(7).trim()});
                if(ok===false) throw Error("NO NAV DATA");
                for(let i=0;i<30 && !this.intersections.has(key);i++)
                    await new Promise(resolve=>setTimeout(resolve,100));
            }
            const routes=this.intersections.get(key);
            if(!routes) throw Error("NAV TIMEOUT");
            const matches=routes.filter(r=>r.name===name);
            if(matches.length!==1) throw Error(matches.length?"AMBIGUOUS AWY":"NOT ON AIRWAY");
            const link=matches[0], dir=reverse?"prevIcao":"nextIcao";
            key=this.icao(link[dir+"Struct"]||link[dir]);
            if(!key) throw Error("END OF AIRWAY");
            if(visited.has(key)) throw Error("AIRWAY LOOP");
            visited.add(key);
            fixes.push(key);
            if(key.slice(7)===exit) return fixes;
        }
        throw Error("OVER 50 FIXES");
    }
    async insertAirway(p) {
        const expected=this.legs.map(l=>l.icao.trimEnd());
        let count=0;
        try {
            for(const fix of p.fixes) {
                const at=p.n+1+count;
                if(this.direct || this.active>at) throw Error();
                expected.splice(at,0,fix);
                this.ready=false;
                await this.call("ADD_WAYPOINT",fix.padEnd(12),at,true);
                await this.read();
                if(this.legs.length!==expected.length || this.legs.some((l,i)=>l.icao.trimEnd()!==expected[i])) throw Error();
                count++;
            }
        } catch {
            this.ready=false;
            throw Error("CHECK FPL "+count+"/"+p.fixes.length);
        }
    }
    holdStep(read) {
        const h=this.hold;
        if(!h) return;
        const clock=read("E:ABSOLUTE TIME","seconds"), lat=read("PLANE LATITUDE","degrees"),
            lon=read("PLANE LONGITUDE","degrees"), mag=read("MAGVAR","degrees"),
            heading=read("PLANE HEADING DEGREES MAGNETIC","degrees");
        if(![clock,lat,lon,mag,heading].every(Number.isFinite) || clock<h.clock ||
           h.signature!==this.signature() || !this.ready || read("SIM ON GROUND","bool")) {
            this.hold=null; return;
        }
        h.clock=clock;
        const north=(h.lat-lat)*60, east=((h.lon-lon+540)%360-180)*60*Math.cos(lat*Math.PI/180);
        h.distance=Math.hypot(north,east);
        const bearing=Math.atan2(east,north)*180/Math.PI-mag;
        const outbound=(h.course+180)%360;
        const error=angle=>(angle+540)%360-180;
        if(h.phase==="IN" && h.distance<.35) {
            if(h.exit) { this.hold=null; return; }
            h.phase="TURN OUT";
        }
        if(h.phase==="TURN OUT" && Math.abs(error(heading-outbound))<10) {
            h.phase="OUT"; h.end=clock+h.seconds;
        }
        if(h.phase==="OUT" && clock>=h.end) h.phase="TURN IN";
        if(h.phase==="TURN IN" && Math.abs(error(heading-h.course))<10) h.phase="IN";
        const desired=h.phase==="TURN IN"?h.course:outbound;
        h.cue=Math.round((360+(h.phase==="IN"?bearing:h.phase==="OUT"?desired:
            heading+h.turn*Math.min(70,(360+(desired-heading)*h.turn)%360)))%360)%360;
    }
    clearance(g,read) {
        const selected=read("AUTOPILOT ALTITUDE LOCK VAR","feet");
        let last=read("INDICATED ALTITUDE","feet");
        const sign=Math.sign(last-g.target);
        const steps=[];
        // Require a continuous monotonic sequence ending at the pilot's
        // selected altitude. Do not infer clearance through a reversal.
        if(sign && Number.isFinite(selected)) {
            for(let i=g.index;i<this.legs.length;i++) {
                if(!this.constraints.has(i)) continue;
                const target=this.constraints.get(i);
                if((last-target)*sign<0 || (target-selected)*sign < -1) break;
                steps.push({index:i,target});
                if(Math.abs(target-selected)<=1) return {steps,selected,sign};
                last=target;
            }
        }
        throw Error("CHECK ALT SEL");
    }
    stopPath(reason) {
        this.arming=null;
        if(this.coupled) {
            this.coupled=null;
            for(const s of this.sides.slice(1)) s.status=reason;
        }
    }
    track(now,read,write) {
        const g=this.path, v=this.coupled;
        if(!v) return;
        const selected=read("AUTOPILOT ALTITUDE LOCK VAR","feet");
        const wheel=read("AUTOPILOT VERTICAL HOLD VAR","feet per minute");
        if(!g || v.signature!==this.signature() ||
           !Number.isFinite(selected) || Math.abs(selected-v.selected)>1 ||
           !Number.isFinite(wheel) || read("SIM ON GROUND","bool") ||
           !read("AUTOPILOT MASTER","bool") || read("AUTOPILOT APPROACH HOLD","bool") ||
           read("AUTOPILOT GLIDESLOPE ACTIVE","bool") || read("STALL WARNING","bool"))
            return this.stopPath("VNAV OFF");
        const alt=read("INDICATED ALTITUDE","feet"), delta=alt-g.target;
        if(!Number.isFinite(alt)) return this.stopPath("ALT DATA");
        if(g.index!==v.steps[0].index) {
            if(g.index!==v.steps[1]?.index || g.active!==v.steps[0].index+1 ||
               Math.abs(alt-v.steps[0].target)>150) return this.stopPath("CHECK CROSSING");
            v.steps.shift();
        }
        if(g.target!==v.steps[0].target) return this.stopPath("CHECK TARGET");
        v.active=g.active;
        const intermediate=v.steps.length>1;
        if((alt-v.selected)*v.sign<75 || read("AUTOPILOT ALTITUDE LOCK","bool"))
            return this.stopPath("CHECK ALT CAP");
        if(!read("AUTOPILOT VERTICAL HOLD","bool")) return this.stopPath("CHECK AP MODE");
        if(now<v.next) return;
        if(Math.abs(wheel-v.last)>60) return this.stopPath("VS OVERRIDE");
        // Track the selected descent angle from TOD. Recover deviations over
        // 45 seconds, blending to direct-to-constraint near the crossing.
        const gs=read("GPS GROUND SPEED","knots");
        const slope=6076.12*Math.tan(this.angle*Math.PI/180);
        let rate=g.vs;
        const level=intermediate && delta*v.sign<50;
        if(level) rate=0;
        else if(delta>0 && g.nm>gs/60) {
            rate=g.tod>0.1?0:Math.min(0,-gs*slope/60-g.deviation*60/45);
        }
        if(!Number.isFinite(rate) || Math.abs(rate)>2500 || (!level && Math.abs(g.vs)>2500))
            return this.stopPath("CHECK RATE");
        v.mode=level?"LVL":rate===0?"ARM":rate>0?"CLB":"PATH";
        const cmd=Math.round(rate/100)*100;
        v.next=now+1000;
        if(Math.abs(wheel-cmd)<50) return;
        v.last=cmd;
        Promise.resolve(write("K:AP_VS_VAR_SET_ENGLISH","feet per minute",cmd))
            .catch(()=>{if(this.coupled===v) this.stopPath("VS FAILED");});
    }
    guidance(read) {
        let active=this.active;
        // During a GPS sequence the legacy plan can lag by one leg. Only
        // bridge an unambiguous adjacent fix while waiting for readback.
        const live=read("GPS WP NEXT ID","string"), prior=this.coupled?.active;
        if(Number.isInteger(prior) && live && this.legs[active]?.id!==live &&
           this.legs[active+1]?.id===live && this.legs.filter(l=>l.id===live).length===1 &&
           (active===prior || active+1===prior)) active++;
        if(!Number.isInteger(active) || active<0) {
            const id=read("GPS WP NEXT ID","string");
            const candidates=this.legs.map((leg,i)=>leg.id===id?i:-1).filter(i=>i>=0);
            if(candidates.length!==1) return null;
            active=candidates[0];
        }
        if(!this.ready || this.direct || !Number.isInteger(active) || !this.legs[active] ||
           !read("GPS IS ACTIVE WAY POINT","bool") ||
           read("GPS WP NEXT ID","string")!==this.legs[active].id) return null;
        const gs=read("GPS GROUND SPEED","knots"), alt=read("INDICATED ALTITUDE","feet");
        if(!Number.isFinite(gs) || gs<30 || !Number.isFinite(alt)) return null;
        let nm=read("GPS WP DISTANCE","nautical miles");
        for(let j=active;j<this.legs.length;j++) {
            const leg=this.legs[j];
            if(j>active) {
                const prev=this.legs[j-1];
                if(!Number.isFinite(leg.along)||!Number.isFinite(prev.along)||leg.along<=prev.along) return null;
                nm+=leg.along-prev.along;
            }
            const target=this.constraints.get(j);
            if(target===undefined) continue;
            if(!Number.isFinite(nm)||nm<0) return null;
            if(nm<.05) {
                if(!this.coupled) return null;
                nm=.05;
            }
            const delta=alt-target, slope=6076.12*Math.tan(this.angle*Math.PI/180);
            return {id:leg.id,index:j,active,target,nm,vs:Math.round(-delta*gs/60/nm),
                tod:delta>0?nm-delta/slope:null, deviation:Math.round(delta-nm*slope)};
        }
        return null;
    }
    async loadVerticalSpeed(read,write) {
        // Transfer a single computed rate into an already selected VS mode.
        // Never engage AP, change altitude preselect or continually override the wheel.
        const before=this.signature(), displayed=this.path;
        this.ready=false;
        await this.read();
        if(this.signature()!==before) throw Error("PLAN CHANGED");
        const path=this.guidance(read);
        if(!path || !displayed || path.active!==displayed.active || path.index!==displayed.index || path.target!==displayed.target)
            throw Error("CHECK ACTIVE LEG");
        if(read("SIM ON GROUND","bool") || !read("AUTOPILOT MASTER","bool") ||
           !read("AUTOPILOT VERTICAL HOLD","bool") || read("AUTOPILOT GLIDESLOPE ACTIVE","bool") ||
           read("AUTOPILOT APPROACH HOLD","bool")) throw Error("CHECK AP MODE");
        const selected=read("AUTOPILOT ALTITUDE LOCK VAR","feet");
        if(!Number.isFinite(selected) || Math.abs(selected-path.target)>1) throw Error("CHECK ALT SEL");
        const rate=Math.round(path.vs/100)*100;
        if(!Number.isFinite(rate)||!rate||Math.abs(rate)>2500 || Math.abs(path.vs-displayed.vs)>100)
            throw Error("CHECK RATE");
        await write("K:AP_VS_VAR_SET_ENGLISH","feet per minute",rate);
        return rate;
    }
    async key(side,key) {
        if(key==="STOP") { this.hold=null; return; }
        if(key==="OFF") { this.stopPath("VNAV OFF"); return; }
        if(this.busy) return;
        const s=this.sides[side];
        s.status="";
        if(key==="CLR") { s.pending=null; s.entry=""; return; }
        if(s.pending && key!=="EXEC") { s.status="EXEC OR CLR"; return; }
        if(["PROC","VNAV","FPL","AWY","HOLD"].includes(key)) { s.view=key; s.menu=null; return; }
        if(key==="UP" || key==="DN") {
            s.index=Math.max(0,Math.min(this.legs.length-1,s.index+(key==="UP"?-1:1)));
            return;
        }
        if(key==="BS") { s.entry=s.entry.slice(0,-1); return; }
        if(/^[A-Z0-9]$/.test(key)) { if(s.entry.length<7) s.entry+=key; return; }
        this.busy=true;
        try {
            if(key==="TURN") { s.left=!s.left; return; }
            if(key==="TIME") { s.seconds=s.seconds===90?60:90; return; }
            if(key==="LEAVE") { if(this.hold) this.hold.exit=!this.hold.exit; return; }
            if(key==="START") {
                if(this.hold || this.coupled) throw Error("END GUIDANCE");
                if(!/^\d{1,3}$/.test(s.entry) || +s.entry>360) throw Error("ENTER INBOUND");
                await this.read();
                const read=(k,u)=>SimVar.GetSimVarValue(k,u), id=read("GPS WP NEXT ID","string");
                const lat=read("GPS WP NEXT LAT","degrees"),lon=read("GPS WP NEXT LON","degrees");
                if(!id || !read("GPS IS ACTIVE WAY POINT","bool") || id!==this.legs[this.active]?.id ||
                   !Number.isFinite(lat+lon) || Math.abs(lat)>90 || Math.abs(lon)>180 ||
                   read("SIM ON GROUND","bool")) throw Error("CHECK FIX");
                this.hold={id,lat,lon,signature:this.signature(),course:Number(s.entry)%360,
                    turn:s.left?-1:1,seconds:s.seconds||60,phase:"IN",clock:0};
                this.holdStep(read);
                s.entry=""; return;
            }
            if(key==="CPL") {
                if(this.hold || this.coupled) throw Error("END GUIDANCE");
                const before=this.signature(), g=this.path, token=this.arming={};
                await this.read();
                if(token!==this.arming) return;
                this.arming=null;
                const read=(k,u)=>SimVar.GetSimVarValue(k,u);
                this.path=this.guidance(read);
                if(!g || before!==this.signature() || g.index!==this.path?.index || g.target!==this.path.target)
                    throw Error("CHECK PATH");
                this.coupled={...this.clearance(this.path,read),signature:before,next:0,
                    last:read("AUTOPILOT VERTICAL HOLD VAR","feet per minute")};
                this.track(performance.now(),read,(...args)=>SimVar.SetSimVarValue(...args));
                return;
            }
            if(key==="VS" && this.coupled) throw Error("VNAV ACTIVE");
            if(key==="VS") {
                const rate=await this.loadVerticalSpeed((k,u)=>SimVar.GetSimVarValue(k,u),
                    (k,u,v)=>SimVar.SetSimVarValue(k,u,v));
                s.status="VS SENT "+rate;
                return;
            }
            if(key==="SYNC") { await this.read(); s.status="SYNCED"; return; }
            if(!this.ready) throw Error("SYNC FIRST");
            if(key==="EXEC") {
                const p=s.pending;
                if(!p) throw Error("NO MOD");
                await this.read();
                s.pending=null;
                if(this.signature()!==p.before) throw Error("PLAN CHANGED");
                if(this.coupled || this.hold) throw Error("END GUIDANCE");
                if(p.fixes) {
                    await this.insertAirway(p);
                    s.entry=""; s.status="AWY INSERTED"; return;
                }
                if(p.local) {
                    if(p.target===null) this.constraints.delete(p.n);
                    else this.constraints.set(p.n,p.target);
                    s.entry=""; s.status="LOCAL VNAV"; return;
                }
                this.ready=false;
                await this.call(p.command,...p.args);
                await this.read();
                const confirmed=p.check(this.legs);
                s.status=confirmed?"ACCEPTED":"CHECK PLAN";
                if(confirmed) {
                    s.entry="";
                    if(s.base && s.menu===s.base) s.base.signature=this.signature();
                    s.menu=null;
                }
                return;
            }
            const n=s.index, total=this.legs.length, leg=this.legs[n];
            const stage=(command,args,check,label)=>{
                s.pending={command,args,check,label,before:this.signature()};
            };
            if(["SID","STAR","APP","RWY","TRANS"].includes(key)) return await this.procedure(s,key);
            if(["PREV","NEXT"].includes(key) && s.menu) {
                const count=s.menu.list.length;
                s.choice=(s.choice+(key==="NEXT"?1:-1)+count)%count;
                return;
            }
            if(key==="SEL" || key==="DROP") {
                const menu=s.menu;
                if(!menu || menu.signature!==this.signature()) throw Error("SELECT PROC");
                const idx=key==="DROP"?-1:s.choice;
                const label=idx<0?"REMOVE "+menu.key:this.procedureName(menu.list[idx]);
                stage(menu.command,[idx],()=>this.plan[menu.field]===idx,label);
                return;
            }
            if(key==="ALT" || key==="UNSET") {
                if(!leg) throw Error("NO WAYPOINT");
                if(key==="ALT" && (!/^\d{1,5}$/.test(s.entry)||Number(s.entry)>25000)) throw Error("ALT 0-25000 FT");
                const target=key==="ALT"?Number(s.entry):null;
                s.pending={local:true,n,target,label:leg.id+" "+(target===null?"REMOVE":target+" FT"),before:this.signature()};
                return;
            }
            if(key==="+" || key==="-") {
                this.angle=Math.max(2,Math.min(40,Math.round(this.angle*10)+(key==="+"?1:-1))/10);
                return;
            }
            if(key==="VIA") {
                if(!s.entry) throw Error("ENTER AIRWAY");
                s.via=s.entry; s.entry=""; return;
            }
            if(key==="REV") { s.reverse=!s.reverse; return; }
            if(key==="EXIT") {
                if(!leg || !n || n===total-1 || !leg.icao || !s.via || !s.entry) throw Error("CHECK VIA EXIT");
                const fixes=await this.airway(leg.icao.trimEnd(),s.via,s.entry,s.reverse);
                if(this.legs[n+1].icao.trimEnd()===fixes[fixes.length-1]) fixes.pop();
                if(!fixes.length) throw Error("ALREADY IN FPL");
                s.pending={n,fixes,label:s.via+" "+s.entry+" +"+fixes.length,before:this.signature()};
                return;
            }
            if(key==="DEL") {
                if(!leg || n===0 || n===total-1) throw Error("ENROUTE ONLY");
                stage("REMOVE_WAYPOINT",[n,true],legs=>legs.length===total-1,"DEL "+leg.id);
                return;
            }
            if(key==="CXL") {
                if(!this.direct) throw Error("NO DIRECT");
                stage("CANCEL_DIRECT_TO",[],()=>!this.direct,"CANCEL DTO");
                return;
            }
            if(!["FROM","TO","INS","DTO"].includes(key)) return;
            let icao=leg?.icao;
            const ident=s.entry;
            if(ident) {
                const found=await this.call("SEARCH_BY_IDENT",ident,0,100);
                const matches=[...new Set(found.filter(v=>typeof v==="string" && v.slice(7).trim()===ident &&
                    (!["FROM","TO"].includes(key) || v[0]==="A")))];
                if(matches.length!==1) throw Error(matches.length?"DUPLICATE ID":"NOT FOUND");
                icao=matches[0];
            } else if(key!=="DTO" || !icao) throw Error("ENTER IDENT");
            const label=key+" "+(ident||leg.id);
            if(key==="DTO") stage("ACTIVATE_DIRECT_TO",[icao],()=>this.direct,label);
            if(key==="FROM") stage("SET_ORIGIN",[icao,true],legs=>legs[0]?.icao===icao,label);
            if(key==="TO") stage("SET_DESTINATION",[icao,true],legs=>legs[legs.length-1]?.icao===icao,label);
            if(key==="INS") {
                if(total<2 || !n) throw Error("SELECT BEFORE");
                stage("ADD_WAYPOINT",[icao,n,true],legs=>legs.length===total+1 && legs[n].icao===icao,label);
            }
        } catch(e) {
            s.status=String(e.message||"FMS ERROR").slice(0,17);
        } finally { this.busy=false; }
    }
    layout(side) {
        const s=this.sides[side];
        if(!s.keyboard && s.view==="PROC") return [["SID","STAR","APP","RWY"],["PREV","NEXT","TRANS","SEL"],["FPL","DROP","CLR","EXEC"]];
        if(!s.keyboard && s.view==="HOLD") return [["TYPE","TURN","TIME","START"],["LEAVE","STOP","CLR","FPL"]];
        if(!s.keyboard && s.view==="AWY") return [["UP","DN","TYPE","VIA"],["REV","EXIT","CLR","EXEC"],["FPL","SYNC"]];
        if(!s.keyboard && s.view==="VNAV") return [["UP","DN","TYPE","ALT"],["-","+","UNSET","FPL"],["CPL","OFF","VS"],["SYNC","CLR","EXEC"]];
        return s.keyboard?
            ["ABCDEF","GHIJKL","MNOPQR","STUVWX","YZ0123","456789"].map(row=>row.split("")).concat([["BS","CLR","DONE"]]):
            [["UP","DN","SYNC","TYPE"],["FROM","TO","INS","DEL"],["DTO","CXL","PROC","VNAV"],["AWY","HOLD","CLR","EXEC"]];
    }
    press(side,x,y) {
        const rows=this.layout(side), s=this.sides[side];
        const top=s.keyboard?100:s.view==="PROC"||s.view==="VNAV"?300:270;
        if(y<top) return;
        const row=rows[Math.floor((y-top)*rows.length/(510-top))];
        const key=row?.[Math.floor(x*row.length/400)];
        if(key==="TYPE" || key==="DONE") s.keyboard=key==="TYPE";
        else if(key) return this.key(side,key);
    }
    draw(side,text,line,cyan,green,amber) {
        const s=this.sides[side];
        text((s.view||"FPL")+" "+side,200,40,32);
        text(this.busy?"WAIT":s.status||s.pending?.label||s.entry||"-----",200,88,31,s.pending||s.status?amber:cyan);
        if(!s.keyboard && s.view==="PROC") {
            if(s.menu) {
                text(s.menu.key+" "+(s.choice+1)+"/"+s.menu.list.length,200,155,30);
                text(this.procedureName(s.menu.list[s.choice]).slice(0,18),200,215,31,green);
            } else {
                text("SELECT PROCEDURE",200,150,30,cyan);
                text("THEN RWY / TRANS",200,212,28);
            }
        } else if(!s.keyboard && s.view==="HOLD") {
            const h=this.hold;
            text("MAN "+(h?.id||this.legs[this.active]?.id||"---")+" "+(h?.phase||"IN CRS"),200,127,26,cyan);
            text(((h?h.turn<0:s.left)?"LEFT ":"RIGHT ")+(h?.seconds||s.seconds||60)+" SEC "+(h?.course??""),200,179,28);
            if(h) text((h.exit?"EXIT ":"")+"TRK "+h.cue+" "+(h.phase==="OUT"?Math.ceil(h.end-h.clock)+"S":h.distance.toFixed(1)+"NM"),200,232,26,green);
        } else if(!s.keyboard && s.view==="AWY") {
            text("FROM "+(this.legs[s.index]?.id||"---"),200,145,30);
            text("VIA "+(s.via||"---")+" "+(s.reverse?"REV":"FWD"),200,206,30,cyan);
        } else if(!s.keyboard && s.view==="VNAV") {
            const g=this.path;
            text((this.legs[s.index]?.id||"---")+" "+(this.constraints.get(s.index)??"---")+" FT",200,132,31,green);
            text((this.coupled?.mode||"ADV")+" "+this.angle.toFixed(1)+"° "+(g?g.id:"NO PATH"),200,177,28,cyan);
            if(g) {
                text("REQ "+g.vs+" FPM",200,222,30);
                text(g.tod===null?"CLIMB":g.tod>0?"TOD "+g.tod.toFixed(1)+" NM":"DEV "+g.deviation+" FT",200,266,29,cyan);
            }
        } else if(!s.keyboard) {
            if(!this.legs.length) text(this.ready?"EMPTY PLAN":"PRESS SYNC",200,205,31,cyan);
            for(let k=-1;k<=1;k++) {
                const j=s.index+k, leg=this.legs[j];
                if(leg) text((k===0?"> ":"  ")+(j+1)+" "+leg.id+(j===this.active?" ACT":""),200,181+52*k,31,k? "white":green);
            }
        }
        const rows=this.layout(side), top=s.keyboard?100:s.view==="PROC"||s.view==="VNAV"?300:270;
        rows.forEach((row,i)=>{
            const h=(510-top)/rows.length, y=top+i*h;
            line(0,y,400,y,cyan);
            row.forEach((key,j)=>{
                const x=j*400/row.length;
                line(x,y,x,y+h,cyan);
                text(key,x+200/row.length,y+h*.68,31,key==="EXEC"?green:cyan);
            });
        });
    }
}
// The SDK supplies the horizontal precipitation raster in aircraft coordinates.
// Use independent maps for the two range selectors. Never extrapolate returns.
class Q400Weather {
    constructor(i) {
        this.name="BSBQ400_WXR_"+i;
    }
    close() {
        const listener=this.listener;
        this.listener=null;
        if(listener) {
            listener.off("MapBinded",this.bound);
            listener.off("MapUpdated",this.updated);
            listener.trigger("JS_UNBIND_BINGMAP",this.name);
        }
        this.uid=this.image=this.config=null;
        this.started=null;
    }
    send(key,...args) {
        const token=this.listener;
        Promise.resolve(Coherent.call(key,this.uid,...args)).catch(()=>{
            if(token===this.listener) this.failed=true;
        });
    }
    open(now) {
        this.started=now;
        this.failed=false;
        const listener=this.listener=RegisterViewListener("JS_LISTENER_MAPS",()=>{
            if(listener!==this.listener) return;
            listener.on("MapBinded",this.bound);
            listener.on("MapUpdated",this.updated);
            listener.trigger("JS_BIND_BINGMAP",this.name,0);
        });
        this.bound=(binder,uid)=>{
            if(listener!==this.listener || binder.friendlyName!==this.name) return;
            this.uid=uid;
            this.config=this.image=null;
            this.send("SHOW_MAP",true);
            this.send("SET_MAP_RESOLUTION",512,512);
            this.send("SET_MAP_HEIGHT_COLORS",[0,0,0]);
            this.send("SET_MAP_CLEAR_COLOR",0);
            this.send("SHOW_MAP_WEATHER",EWeatherRadar.HORIZONTAL,Math.PI*2/3);
        };
        this.updated=(uid,src)=>{
            if(uid!==this.uid || !src || !this.config || listener!==this.listener) return;
            const config=this.config, image=new Image();
            image.onload=()=>{
                if(listener!==this.listener || this.config!==config || uid!==this.uid) return;
                this.image=image;
                this.timestamp=performance.now();
            };
            image.src=src;
        };
    }
    draw(c,now,read,range,gain,dim) {
        if(typeof RegisterViewListener!=="function" || typeof EWeatherRadar==="undefined" ||
           typeof Image==="undefined" || typeof Coherent==="undefined") return "WX N/A";
        if(!this.listener) this.open(now);
        if(this.failed || now-(this.image?this.timestamp:this.started)>8000) {
            this.close();
            return "WX FAIL";
        }
        if(this.uid==null) return "WX WAIT";
        const config=range+"/"+gain;
        if(config!==this.config) {
            this.config=config;
            this.started=now;
            this.image=null;
            this.next=0;
            const factor=Math.pow(2,-gain/5);
            this.send("SET_MAP_WEATHER_RADAR_COLORS",[0,0xff008800,0xff0088ff,0xff0000ff],
                [.5,2.75,12.5,12.5].map(rate=>rate*factor));
        }
        if(now>=this.next) {
            this.next=now+250;
            const lat=read("PLANE LATITUDE","degrees"),long=read("PLANE LONGITUDE","degrees");
            if(!Number.isFinite(lat+long)) { this.close(); return "WX FAIL"; }
            this.send("SET_MAP_PARAMS",{lat,long},range*1852);
        }
        if(!this.image || now-this.timestamp>3000) return "WX WAIT";
        c.save();
        c.globalAlpha*=1-dim/10;
        c.beginPath(); c.moveTo(200,201);
        c.arc(200,201,118,-5*Math.PI/6,-Math.PI/6);
        c.closePath(); c.clip();
        c.drawImage(this.image,82,83,236,236);
        c.restore();
        return "WX";
    }
}
class BSBQ400Panel extends BaseInstrument {
    get templateID() { return "BSBQ400Panel"; }
    get guidanceKeys() {
        return [
            ["AP","MASTER",174,209,"AP_MASTER"],["YD","YAW DAMPER",242,208,"YAW_DAMPER_TOGGLE"],
            ["HDG","HEADING LOCK",309,209,"AP_HDG_HOLD"],["NAV","NAV1 LOCK",267,289,"AP_NAV1_HOLD"],
            ["ALT","ALTITUDE LOCK",231,366,"AP_ALT_HOLD"],["VS","VERTICAL HOLD",299,368,"AP_VS_HOLD"]
        ];
    }
    input(x,y,wheel) {
        const powered=i=>SimVar.GetSimVarValue("ELECTRICAL MAIN BUS VOLTAGE:"+i,"volts")>=18;
        const send=k=>SimVar.SetSimVarValue("K:"+k,"number",1);
        const sheet=Number(this.urlConfig.index);
        if(sheet===1 && x>=405 && x<769 && !wheel) {
            const i=y<469?1:2, ny=(y-(i===1?1:471))*510/(i===1?468:464);
            const key="L:BSB_Q4_PAGE_SYS"+i;
            if(powered(i) && ny>=0 && ny<=355 && SimVar.GetSimVarValue("L:BSB_Q4_SYS"+i,"number"))
                return SimVar.SetSimVarValue(key,"number",(SimVar.GetSimVarValue(key,"number")+1)%4);
        }
        if(sheet===1 && x<69 && y>=276 && y<320 && powered(1) && !wheel)
            return SimVar.SetSimVarValue("L:BSB_Q4_HUD_OFF","number",SimVar.GetSimVarValue("L:BSB_Q4_HUD_OFF","number")?0:1);
        if(sheet===2 && !wheel && (powered(1)||powered(2))) {
            for(const [,,cx,cy,event] of this.guidanceKeys)
                if(Math.abs(x-cx)<30 && Math.abs(y-cy)<35) return send(event);
        }
        if(sheet!==3) return;
        if(y>=2 && y<167 && !wheel) {
            const side=x>=5 && x<255?1:x>=264 && x<513?2:0;
            if(!side || !powered(side)) return;
            const key="L:BSB_Q4_PAGE"+side;
            const page=SimVar.GetSimVarValue(key,"number");
            if(page===3 && y>21) return this.route?.press(side,(x-(side===1?5:264))*400/(side===1?250:249),(y-2)*510/165);
            return SimVar.SetSimVarValue(key,"number",(page+(x<(side===1?130:389)?3:1))%4);
        }
        if(y<593 || y>=796) return;
        for(const [side,left] of [[1,821],[2,620]]) {
            if(!powered(side) || x<left || x>=left+200) continue;
            const i=x-left<100?1:2;
            if(y>=746) {
                if(i!==1) return; // ATC display
                const channel=x-left<50?1:2;
                if(wheel) return send("COM"+channel+"_VOLUME_"+(wheel<0?"INC":"DEC"));
                if(y<769) {
                    const enabled=SimVar.GetSimVarValue("COM RECEIVE:"+channel,"bool");
                    return SimVar.SetSimVarValue("K:COM"+channel+"_RECEIVE_SELECT","number",enabled?0:1);
                }
                return SimVar.SetSimVarValue("K:"+(side===1?"PILOT":"COPILOT")+"_TRANSMITTER_SET","number",channel-1);
            }
            if(y>=695) return;
            const com=y<644;
            const prefix=com?(i===1?"COM":"COM2"):"NAV"+i;
            if(!wheel) return send(com?(i===1?"COM_STBY_RADIO_SWAP":"COM2_RADIO_SWAP"):prefix+"_RADIO_SWAP");
            const part=(x-left)%100<50?"WHOLE":"FRACT";
            return send(prefix+"_RADIO_"+part+(wheel<0?"_INC":"_DEC"));
        }
    }
    disconnectedCallback() {
        if(this.weather) for(const radar of this.weather) radar?.close();
        super.disconnectedCallback?.();
    }
    connectedCallback() {
        super.connectedCallback();
        if(Number(this.urlConfig.index)===3 && !this.route) {
            this.route=new Q400Route((name,...args)=>Promise.race([
                Coherent.call(name,...args),
                new Promise((_,reject)=>setTimeout(()=>reject(Error("SYNC TIMEOUT")),6000))
            ]));
            if(typeof RegisterViewListener==="function") {
                this.facilities=RegisterViewListener("JS_LISTENER_FACILITY");
                this.facilities.on("SendAirport",data=>this.route.receiveAirport(data));
                this.facilities.on("SendIntersection",data=>this.route.receiveIntersection(data));
                this.plans=RegisterViewListener("JS_LISTENER_FLIGHTPLAN",()=>this.route.key(1,"SYNC"));
            }
        }
        this.ctx = this.querySelector("canvas").getContext("2d");
        this.last = -Infinity;
        const canvas=this.ctx.canvas;
        if(!this.handleInput) {
            this.handleInput=event=>{
                const rect=canvas.getBoundingClientRect();
                if(!rect.width || !rect.height) return;
                this.input((event.clientX-rect.left)*1024/rect.width,
                    (event.clientY-rect.top)*1024/rect.height,event.deltaY||0);
            };
            canvas.addEventListener("click",this.handleInput);
            canvas.addEventListener("wheel",this.handleInput);
        }
    }
    Update() {
        super.Update();
        const c = this.ctx, now = performance.now();
        if (!c || now - this.last < 50) return;
        this.last = now;
        const read = (name, unit="number") => SimVar.GetSimVarValue(name, unit);
        if(Number(this.urlConfig.index)===1) {
            if(!this.systems) this.systems=new Q400Systems();
            this.systems.update(now,read,(...args)=>SimVar.SetSimVarValue(...args));
        }
        const systems=this.systems;
        const weather=this.weather??(this.weather=[]);
        if(systems) for(const i of [1,2]) {
            if(!bus(i) || read("L:BSB_Q4_SYS"+i) || read("L:BSB_Q4_RADAR")<2) weather[i]?.close();
        }
        if(Number(this.urlConfig.index)===4) c.clearRect(0,0,1024,1024);
        else { c.fillStyle="black"; c.fillRect(0,0,1024,1024); }
        if (!bus(1) && !bus(2)) {
            this.route?.stopPath("POWER LOSS");
            if(this.route) {
                this.route.hold=null;
                SimVar.SetSimVarValue("L:BSB_Q4_VNAV_COUPLED","number",0);
            }
            if(this.route && this.route.path) {
                this.route.path=null;
                SimVar.SetSimVarValue("L:BSB_Q4_VNAV_AVAILABLE","number",0);
            }
            return;
        }
        const green = "#51ff86", cyan = "#56e5ff", amber = "#ffbe46";
        function text(value,x,y,size=21,color="white") {
            c.fillStyle=color;
            c.font="bold "+size+"px monospace";
            c.textAlign="center";
            c.fillText(String(value),x,y);
        }
        function screen(x,y,w,h,render,dimmer) {
            c.save();
            if(dimmer) c.globalAlpha=1-local(dimmer)/10;
            c.translate(x,y);
            c.scale(w/400,h/510);
            c.beginPath();
            c.rect(0,0,400,510);
            c.clip();
            render();
            c.restore();
        }
        const hdg = read("PLANE HEADING DEGREES MAGNETIC","degrees");
        const speed = read("AIRSPEED INDICATED","knots");
        const alt = read("INDICATED ALTITUDE","feet");
        const flaps = read("TRAILING EDGE FLAPS LEFT ANGLE","degrees");
        const gear = read("GEAR TOTAL PCT EXTENDED","percent");
        const heading = n => String((Math.round(n)+360)%360).padStart(3,"0");
        const deg=Math.PI/180, magenta="#ff64ec";
        const clamp=(v,max)=>Math.max(-max,Math.min(max,v));
        const local=key=>read("L:BSB_Q4_"+key);
        const round=Math.round;
        function bus(i) { return read("ELECTRICAL MAIN BUS VOLTAGE:"+i,"volts")>=18; }
        const active=read("GPS IS ACTIVE WAY POINT","bool");
        const bug=read("AUTOPILOT HEADING LOCK DIR","degrees");
        const ra=read("RADIO HEIGHT","feet");
        function line(x,y,X,Y,color="white",width=2) {
            c.beginPath(); c.strokeStyle=color; c.lineWidth=width;
            c.moveTo(x,y); c.lineTo(X,Y); c.stroke();
        }
        function box(x,y,w,h,color="black") {
            c.fillStyle=color; c.fillRect(x,y,w,h);
        }
        function attitude(standby) {
            c.save();
            c.beginPath(); c.rect(67,43,248,209); c.clip();
            c.translate(191,148);
            const bank=read("PLANE BANK DEGREES","degrees");
            const pitch=read("PLANE PITCH DEGREES","degrees");
            c.save(); c.rotate(bank*deg); c.translate(0,-pitch*4);
            box(-500,-1000,1000,1000,"#146ac3");
            box(-500,0,1000,1000,"#865021");
            for(let a=-90;a<=90;a+=5) {
                const w=a===0?500:a%10?19:36;
                line(-w,-4*a,w,-4*a);
                if(a && a%10===0) for(const side of [-1,1]) text(Math.abs(a),side*51,5-4*a,14);
            }
            c.restore();
            for(const a of [-60,-45,-30,-20,-10,0,10,20,30,45,60]) {
                c.save(); c.rotate(a*deg); line(0,-99,0,a%30?-93:-87); c.restore();
            }
            c.save(); c.rotate(bank*deg); text("▲",0,-76,17,"yellow"); c.restore();
            if(!standby && read("AUTOPILOT FLIGHT DIRECTOR ACTIVE","bool")) {
                const x=clamp((bank-read("AUTOPILOT FLIGHT DIRECTOR BANK","degrees"))*2,80);
                const y=clamp((read("AUTOPILOT FLIGHT DIRECTOR PITCH","degrees")-pitch)*4,70);
                line(x,-50,x,50,magenta,4); line(-65,y,65,y,magenta,4);
            }
            for(const s of [-1,1]) {
                line(s*80,0,s*27,0,"yellow",5); line(s*27,0,s*27,10,"yellow",4);
            }
            box(-3,-3,6,6,"yellow"); c.restore();
        }
        function tape(x,w,value,step,spacing) {
            c.save(); c.beginPath(); c.rect(x,43,w,209); c.clip();
            box(x,43,w,209,"#253342");
            for(let i=-6;i<=6;i++) {
                const v=(round(value/step)+i)*step, y=148+(value-v)*spacing/step;
                if(x===0 && v<0) continue;
                const edge=x?x:x+w;
                line(edge,y,edge+(x?7:-7),y);
                if(Math.abs(y-148)>22) text(v,x+w/2+(x?3:-3),y+5,15);
            }
            box(x,133,w,30);
            text(round(value),x+w/2,155,x?18:23,green); c.restore();
        }
        function compass(x,y,r,i) {
            const gps=read("GPS DRIVES NAV1","bool");
            const course=gps?read("GPS WP DESIRED TRACK","degrees"):read("NAV OBS:"+i,"degrees");
            const valid=gps?active:read("NAV HAS NAV:"+i,"bool");
            const color=gps?magenta:green;
            c.save(); c.translate(x,y);
            for(let a=0;a<360;a+=5) {
                c.save(); c.rotate((a-hdg)*deg);
                line(0,-r,0,-r+(a%10?4:9));
                if(a%30===0) text(({0:"N",90:"E",180:"S",270:"W"})[a]||a/10,0,24-r,15);
                c.restore();
            }
            c.save(); c.rotate((bug-hdg)*deg); text("▼",0,9-r,18,cyan); c.restore();
            if(valid) {
                c.save(); c.rotate((course-hdg)*deg);
                const offset=clamp(read(gps?"GPS HSI NEEDLE":"NAV CDI:"+i)/127,1)*r*.45;
                for(const n of [-2,-1,1,2]) box(n*r*.225-2,-2,4,4,"white");
                line(0,-r*.72,0,-r*.32,color,3); text("▲",0,-r*.55,17,color);
                line(offset,-r*.3,offset,r*.3,color,4); line(0,r*.32,0,r*.72,color,3);
                c.restore();
            }
            line(-13,0,13,0); line(0,-11,0,15); line(-5,11,5,11);
            c.restore();
            text(gps?"FMS":"VOR "+i,45,y-44,18,color);
            text(valid?heading(course)+"°":"---",45,y-21,18,color);
            text(heading(hdg)+"°",x,y-r-5,20);
            text("HDG",354,y-44,16,cyan); text(heading(bug)+"°",354,y-21,18,cyan);
        }
        function pfd(i) {
            const standby=i===3;
            if(standby) { c.save(); c.scale(1,1.72); }
            attitude(standby);
            const adc=standby?3:local("ADC_SRC")||i;
            const baro=read("KOHLSMAN SETTING MB:"+adc,"millibars");
            const altitude=adc===1?alt:read("INDICATED ALTITUDE:"+adc,"feet");
            tape(0,66,speed,10,31); tape(316,84,round(altitude/10)*10,100,25);
            text(round(baro)+" HPA",346,275,16,cyan);
            if(standby) { text("STBY",190,30,21); c.restore(); return; }
            const mode=(items)=>items.find(([key])=>read("AUTOPILOT "+key,"bool"))?.[1]||"";
            text(mode([["APPROACH HOLD","APP"],["NAV1 LOCK","NAV"],["HEADING LOCK","HDG"],["WING LEVELER","LVL"]]),82,28,20,green);
            text(read("AUTOPILOT MASTER","bool")?"AP":read("AUTOPILOT FLIGHT DIRECTOR ACTIVE","bool")?"FD":"",191,28,20,green);
            text(mode([["GLIDESLOPE ACTIVE","GS"],["ALTITUDE LOCK","ALT"],["VERTICAL HOLD","VS"],["AIRSPEED HOLD","IAS"]]),281,28,20,green);
            text(round(read("AUTOPILOT ALTITUDE LOCK VAR","feet")),362,28,17,cyan);
            const dh=local("DH"+i), ref=local("SPEED"+i);
            if(ref) text(ref,25,28,15,cyan);
            const mda=local("MDA"+i);
            if(dh) text((mda?"MDA ":"DH ")+dh,54,275,16,cyan);
            const level=systems?.WARN?.active.length?"WARN":"CAUT", alert=systems?.[level];
            if(alert?.active.length) {
                const color=level==="WARN"?"red":amber;
                box(120,71,142,24,"black");
                text((alert.latched?"* ":"")+alert.active[Math.floor(now/2000)%alert.active.length],191,89,17,color);
            }
            if(local("ADC_TEST")||local("PFD_TEST")) text("DISPLAY TEST",191,115,22,amber);
            if(local("METRIC")) text(round(altitude*.3048)+" M",265,63,16,cyan);
            if(ra<2500) text("RA "+Math.max(0,round(ra)),191,242,18,dh && (mda?altitude:ra)<=dh?amber:"white");
            if(read("NAV HAS GLIDE SLOPE:"+i,"bool") && !read("GPS DRIVES NAV1","bool")) {
                for(const y of [76,112,148,184,220]) box(301,y-2,5,4,"white");
                text("◆",303,154+clamp(read("NAV GSI:"+i)/119,1)*72,18,green);
            }
            if(i===1) text("HUD",32,301,15,local("HUD_OFF")?"white":green);
            compass(191,394,99,i);
            if(local("VNAV_AVAILABLE") && !local("VNAV_HIDE")) {
                text(local("VNAV_COUPLED")?"V CPL":"VNAV",48,389,15,magenta);
                text(local("VNAV_TARGET"),48,409,16,magenta);
                text(local("VNAV_RATE"),48,429,16,magenta);
            }
            text("VS",348,443,16); text(round(read("VERTICAL SPEED","feet per minute")/10)*10,348,467,18,green);
            text("GS "+round(read("GPS GROUND SPEED","knots")),48,467,16);
        }
        function mfd(i) {
            const range=[5,10,20,40,80,160,320][local("RANGE"+i)] || 20;
            const page=local("PAGE_SYS"+i);
            if(local("SYS"+i) && page) {
                const row=(name,value,n,color=green)=>{
                    text(name,103,78+n*40,17);
                    text(value,294,78+n*40,18,color);
                };
                if(page===1) {
                    text("FUEL  /  APU",200,32,22,cyan);
                    for(const e of [1,2]) {
                        const side=e===1?"LEFT":"RIGHT";
                        row(side+" GAL",round(read("FUEL TANK "+side+" MAIN QUANTITY","gallons")),e-1);
                        row("AUX PUMP "+e,read("GENERAL ENG FUEL PUMP SWITCH:"+e,"bool")?"ON":"OFF",e+1);
                    }
                    row("XFER CMD",["LEFT","OFF","RIGHT"][1+local("XFER")],4);
                    row("APU RPM",round(read("APU PCT RPM","percent"))+"%",5);
                    row("APU GEN",read("APU GENERATOR ACTIVE:1","bool")?"ON":"OFF",6);
                } else if(page===2) {
                    text("AIR  /  PRESS",200,32,22,cyan);
                    for(const e of [1,2]) {
                        row("PACK "+e,local("PACK_ON"+e)?"ON":"OFF",e-1);
                        row(e===1?"FLT EST":"CAB EST",systems.temp[e-1].toFixed(1)+" °C",e+1);
                    }
                    row("CAB ALT",round(read("PRESSURIZATION CABIN ALTITUDE","feet"))+" FT",4);
                    row("DIFF",read("PRESSURIZATION PRESSURE DIFFERENTIAL","psi").toFixed(1)+" PSI",5);
                    row("CAB MODE",local("CAB_MANUAL")?"MAN":"AUTO",6);
                } else {
                    text("STATUS  /  TEST",200,32,22,cyan);
                    row("FDR",local("FDR_OFF")?"OFF":systems.records.length+" SAMPLES",0);
                    row("PITCH / ROLL",[local("PITCH_DISC"),local("ROLL_DISC")].map(x=>x?"DISC":"NORM").join("/"),1);
                    row("STEERING",local("STEERING_OFF")?"OFF":"ON",2);
                    row("IRS SELECT",["OFF","ALIGN","NAV","ATT"][local("IRS")],3);
                    row("EMER LT",local("EMER_ARM")?"ARM":"OFF",4);
                    row("WX SET",local("RADAR")+" / "+(local("TILT")-15)+"°",5);
                    row("BOOT ZONE",local("BOOT_ZONE"),6);
                }
                text("NEXT >",346,347,14,cyan);
            } else if(local("SYS"+i)) {
                text("NEXT >",346,347,14,cyan);
                text("ELECTRICAL",200,32,22,cyan);
                for(const e of [1,2]) {
                    const x=e===1?98:302;
                    text("DC BUS "+e,x,77,18);
                    text(read("ELECTRICAL MAIN BUS VOLTAGE:"+e,"volts").toFixed(1)+" V",x,111,25,bus(e)?green:amber);
                    text("BAT "+read("ELECTRICAL BATTERY VOLTAGE:"+e,"volts").toFixed(1),x,152,20);
                    text(read("GENERAL ENG GENERATOR ACTIVE:"+e,"bool")?"GEN ON":"GEN OFF",x,190,21,read("GENERAL ENG GENERATOR ACTIVE:"+e,"bool")?green:amber);
                }
                text("LANDING GEAR",200,246,19,cyan);
                ["LEFT","CENTER","RIGHT"].forEach((leg,j)=>{
                    const v=read("GEAR "+leg+" POSITION","percent");
                    text(leg,70+j*130,284,18); text(v>99?"DOWN":v<1?"UP":"TRANSIT",70+j*130,319,21,v>99?green:amber);
                });
            } else {
                text("NAV",44,29,20,green); text(range+" NM",349,29,18,cyan);
                if(local("RADAR")) {
                    const radar=weather[i]??(weather[i]=new Q400Weather(i));
                    const state=local("RADAR")===1?"WX STBY":
                        radar.draw(c,now,read,range,local("GAIN"),local("WX_DIM"+i));
                    text(state,47,66,15,state==="WX"?green:amber);
                }
                compass(200,201,120,i);
                if(active) {
                    const distance=read("GPS WP DISTANCE","nautical miles");
                    const bearing=(read("GPS WP BEARING","degrees")-hdg)*deg;
                    const id=read("GPS WP NEXT ID","string");
                    text(id,132,29,18,magenta); text(distance.toFixed(1),246,29,18);
                    if(distance<=range) {
                        const x=200+Math.sin(bearing)*distance*118/range, y=201-Math.cos(bearing)*distance*118/range;
                        text("◇",x,y,22,magenta); text(id,x,y<120?y+20:y-16,15,magenta);
                    }
                }
                text("GS "+round(read("GPS GROUND SPEED","knots")),52,336,17);
                text(heading(read("AMBIENT WIND DIRECTION","degrees"))+"/"+round(read("AMBIENT WIND VELOCITY","knots")),346,336,17,cyan);
            }
            line(9,357,390,357);
            if(i===1) {
                ["AILERON","ELEVATOR","RUDDER"].forEach((k,j)=>{
                    const y=393+j*44;
                    text(k,74,y,18); line(158,y-6,375,y-6);
                    line(266,y-14,266,y+2);
                    box(263+100*clamp(read(k+" POSITION","position"),1),y-16,6,20,green);
                });
            } else {
                text("HYDRAULIC   PSI",200,399,21,cyan);
                for(const e of [1,2]) {
                    const psi=round(read("HYDRAULIC PRESSURE:"+e,"psi"));
                    text("SYS "+e,100*e*2-100,438,17);
                    text(psi,100*e*2-100,477,27,psi?green:amber);
                }
            }
        }
        function engines() {
            function dial(x,y,r,v,scale) {
                c.save(); c.translate(x,y);
                c.beginPath(); c.arc(0,0,r,.75*Math.PI,2.25*Math.PI);
                c.strokeStyle="white"; c.lineWidth=2; c.stroke();
                c.rotate(-135*deg);
                for(let j=0;j<=10;j++) {
                    line(0,-r,0,6-r); c.rotate(27*deg);
                }
                c.rotate((270*Math.min(1,Math.max(0,v/scale))-297)*deg);
                line(0,-r,0,-r*.56,green,4); c.restore();
                box(x-r*.68,y-6,r*1.36,25);
                text(round(v),x,y+14,r>40?24:19,green);
            }
            for(const e of [1,2]) {
                const x=e===1?131:269, edge=e===1?40:360;
                const value=(key,u)=>read(key+":"+e,u);
                dial(x,63,51,value("TURB ENG MAX TORQUE PERCENT","percent"),120);
                dial(edge,69,34,value("TURB ENG N2","percent"),110);
                dial(x,177,51,value("PROP RPM","rpm"),1200);
                dial(x,291,51,value("TURB ENG ITT","celsius"),1000);
                text("NH",edge,27,18); text("FF LB/H",edge,148,15);
                text(round(value("ENG FUEL FLOW PPH","pounds per hour")),edge,178,21,green);
                text("NL",edge,245,17); text(round(value("TURB ENG N1","percent")),edge,275,21,green);
                text(round(value("ENG OIL PRESSURE","psi")),edge,361,23,green);
                text(round(value("ENG OIL TEMPERATURE","celsius")),edge,397,23,green);
            }
            ["TRQ","NP","ITT"].forEach((label,j)=>text(label,200,30+114*j,17,cyan));
            text("OIL PRESS   PSI",200,361,19); text("OIL TEMP   °C",200,397,19);
            text("FUEL "+round(read("FUEL TOTAL QUANTITY WEIGHT","pounds"))+" LB",140,434,21,cyan);
            text("SAT "+round(read("AMBIENT TEMPERATURE","celsius"))+"°",334,434,18);
            text("FLAPS "+round(flaps),77,473,18);
            text(gear>99?"DOWN":gear<1?"UP":"TRANSIT",327,473,20,gear>99?green:amber);
            if(local("GEAR_TEST")||local("GEAR_CHECK")||local("GEAR_VERIFY")) text("GEAR TEST",200,473,18,amber);
            else if(local("LAMP_TEST")) text("TEST",200,473,22,amber);
            else if(local("FIRE_TEST")||read("ENG FIRE:1","bool")||read("ENG FIRE:2","bool")) text("FIRE",200,473,22,"red");
            else if(local("BAG_TEST")) text("BAG FIRE",200,473,18,"red");
            else if(local("STALL_TEST")||read("STALL WARNING","bool")) text("STALL",200,473,22,"red");
            else if(read("PRESSURIZATION CABIN ALTITUDE","feet")>10000) text("CABIN ALT",200,473,18,"red");
            else if(local("GUST")) text("LOCK",200,473,18,amber);
            else if(local("TO_TEST")) text("TO TEST",200,473,18,amber);
            else if(local("FDR_TEST")) text("FDR TEST",200,473,18,amber);
            else if(local("OSG_TEST")) text("OSG TEST",200,473,18,amber);
            else if(read("STRUCTURAL ICE PCT","percent")>1) text("ICE",200,473,18,amber);
            else if(read("BRAKE PARKING POSITION","bool")) text("PARK BRAKE",200,473,18,amber);
        }
        function clock(i) {
            const time=local("CLOCK_MODE"+i)?systems.elapsed[i-1]:read(local("TIME"+i)?"E:LOCAL TIME":"E:ZULU TIME","seconds");
            const pad=n=>String(Math.floor(n)%60).padStart(2,"0");
            text(pad(time/3600)+":"+pad(time/60),805,i===1?609:662,19,green);
            text(pad(time),805,i===1?635:688,18,green);
        }
        function primary() {
                for(const i of [1,2]) if(bus(i)) {
                    screen(2,i===1?0:515,401,i===1?513:509,()=>pfd(i),"PFD"+i);
                    screen(405,i===1?1:471,364,i===1?468:464,()=>mfd(i),"MFD"+i);
                    clock(i);
                }
                screen(772,1,242,312,engines,"ED");
                screen(843,589,178,178,()=>pfd(3));
        }
        const route=this.route;
        if(route) {
            route.path=route.guidance(read);
            route.holdStep(read);
            route.track(now,read,(...args)=>SimVar.SetSimVarValue(...args));
            if(now>=(this.nextPathUpdate||0)) {
                this.nextPathUpdate=now+500;
                route.flyPad(read);
                const publish=(key,v)=>SimVar.SetSimVarValue("L:BSB_Q4_VNAV_"+key,"number",v);
                publish("COUPLED",route.coupled?1:0);
                publish("AVAILABLE",route.path?1:0);
                if(route.path) {
                    publish("RATE",route.path.vs);
                    publish("TARGET",route.path.target);
                }
            }
            if((route.session || route.constraints.size || route.hold) && !route.busy && now>=(this.nextSync||0)) {
                this.nextSync=now+5000;
                route.busy=true;
                route.read().catch(()=>{route.ready=false;}).finally(()=>{route.busy=false;});
            }
        }
        function fms(i) {
            const field=(label,value,x,y)=>{
                text(label,x,y,25,cyan); text(value,x,y+42,34,green);
            };
            const page=local("PAGE"+i);
            text("<",23,47,30,cyan); text(">",377,47,30,cyan);
            if(page===3) {
                if(route) route.draw(i,text,line,cyan,green,amber);
                else text("FMS OFFLINE",200,205,31,amber);
                return;
            }
            if(page===1) {
                text("POS "+i,200,47,32);
                field("LAT",read("PLANE LATITUDE","degrees").toFixed(3),97,109);
                field("LON",read("PLANE LONGITUDE","degrees").toFixed(3),301,109);
                field("GS KT",round(read("GPS GROUND SPEED","knots")),97,209);
                field("TAS KT",round(read("AIRSPEED TRUE","knots")),301,209);
                field("WIND",heading(read("AMBIENT WIND DIRECTION","degrees"))+"°",97,309);
                field("KT",round(read("AMBIENT WIND VELOCITY","knots")),301,309);
                field("GPS ALT FT",round(read("GPS POSITION ALT","feet")),97,420);
                field("SAT °C",round(read("AMBIENT TEMPERATURE","celsius")),301,420);
                return;
            }
            if(page===2) {
                text("FUEL "+i,200,47,32);
                const fuel=read("FUEL TOTAL QUANTITY WEIGHT","pounds");
                const flow=e=>read("ENG FUEL FLOW PPH:"+e,"pounds per hour");
                const rate=flow(1)+flow(2);
                field("LB",round(fuel),97,109);
                field("LB/H",round(rate),301,109);
                field("LEFT LB/H",round(flow(1)),97,209);
                field("RIGHT LB/H",round(flow(2)),301,209);
                field("HRS AT FLOW",rate>0?(fuel/rate).toFixed(1):"---",200,309);
                const ete=read("GPS WP ETE","seconds");
                field("EST LB AT NEXT",active && rate>0 && ete>0?round(fuel-rate*ete/3600):"---",200,420);
                return;
            }
            text("NAV "+i,200,47,32);
            if(active) {
                field("FROM",read("GPS WP PREV ID","string")||"-----",93,109);
                field("TO",read("GPS WP NEXT ID","string"),302,109);
                field("BRG",heading(read("GPS WP BEARING","degrees"))+"°",93,209);
                field("DIST NM",read("GPS WP DISTANCE","nautical miles").toFixed(1),302,209);
                field("DTK",heading(read("GPS WP DESIRED TRACK","degrees"))+"°",93,309);
                const sec=Math.max(0,round(read("GPS WP ETE","seconds")));
                field("ETE M:S",Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0"),302,309);
            } else {
                text("NO ACTIVE LEG",200,158,29,amber);
                field("LAT",read("PLANE LATITUDE","degrees").toFixed(3),97,280);
                field("LON",read("PLANE LONGITUDE","degrees").toFixed(3),301,280);
            }
            field("GS KT",round(read("GPS GROUND SPEED","knots")),93,420);
            field("TRK",heading(read("GPS GROUND MAGNETIC TRACK","degrees"))+"°",302,420);
        }
        function radio(i) {
            line(200,0,200,510,cyan);
            for(const e of [1,2]) {
                const x=e===1?100:300;
                for(const [j,k] of ["COM","NAV"].entries()) {
                    const y=30+j*128;
                    text((j?"VOR":"VHF")+e,x,y,23);
                    text(read(k+" ACTIVE FREQUENCY:"+e,"MHz").toFixed(j?2:3),x,y+44,36,green);
                    text(read(k+" STANDBY FREQUENCY:"+e,"MHz").toFixed(j?2:3),x,y+83,31,cyan);
                }
            }
            for(const y of [128,256,384]) line(0,y,400,y,cyan);
            text("ADF"+i,100,292,24);
            text(read("ADF ACTIVE FREQUENCY:"+i,"KHz").toFixed(1),100,346,34,green);
            text("DME"+i,300,292,24);
            text(read("NAV HAS DME:"+i,"bool")?read("NAV DME:"+i,"nautical miles").toFixed(1):"---",300,346,33,green);
            line(100,384,100,510,cyan);
            line(0,442,200,442,cyan);
            for(const channel of [1,2]) {
                const x=channel*100-50;
                text("RX"+channel,x,410,22,read("COM RECEIVE:"+channel,"bool")?green:"white");
                text(round(read("COM VOLUME:"+channel,"percent"))+"%",x,434,18,cyan);
                text("TX"+channel,x,471,24,read("COM TRANSMIT:"+channel,"bool")?green:"white");
            }
            if(local("RADIO"+i+"_HOT_MIC_SW")) text("HOT",50,501,18,amber);
            if(local("RADIO"+i+"_NORM_EMER_SW")) text("EMER",150,501,18,amber);
            text("ATC",300,427,24);
            text(String(round(read("TRANSPONDER CODE:1"))).padStart(4,"0"),300,479,35,green);
        }
        const guidance=()=>{
            for(const [label,key,x,y] of this.guidanceKeys) {
                text(label,x,y+7,21);
                if(read("AUTOPILOT "+key,"bool")) box(x-19,y-25,38,6,green);
            }
        }
        function hud() {
            if(!bus(1) || local("HUD_OFF")) return;
            const ink="#69ff7c", pitch=read("PLANE PITCH DEGREES","degrees");
            const bank=read("PLANE BANK DEGREES","radians");
            const gs=read("GPS GROUND SPEED","knots"), vs=read("VERTICAL SPEED","feet per minute");
            const fy=512/Math.tan(13.3*deg), fx=512/Math.tan(16.22*deg);
            c.save(); c.beginPath(); c.rect(190,170,644,690); c.clip();
            c.translate(512,512); c.rotate(bank);
            for(let n=-85;n<=85;n+=5) {
                if(Math.abs(n+pitch)>18) continue;
                const y=-fy*Math.tan((n+pitch)*deg);
                for(const sign of [-1,1]) {
                    if(n<0) {
                        for(let j=50;j<155;j+=30) line(sign*j,y,sign*(j+16),y,ink,4);
                    } else line(sign*50,y,sign*(n?165:330),y,ink,4);
                    if(n) text(Math.abs(n),sign*198,y+10,29,ink);
                }
            }
            if(gs>30) {
                const drift=(read("GPS GROUND MAGNETIC TRACK","degrees")-hdg+540)%360-180;
                const angle=Math.atan2(vs,gs*101.269);
                if(Math.abs(drift)<16) {
                    const x=fx*Math.tan(drift*deg), y=-fy*Math.tan(pitch*deg+angle);
                    c.beginPath(); c.arc(x,y,21,0,Math.PI*2); c.strokeStyle=ink; c.lineWidth=4; c.stroke();
                    line(x-59,y,x-21,y,ink,4); line(x+21,y,x+59,y,ink,4); line(x,y-21,x,y-44,ink,4);
                }
            }
            c.restore();
            for(const s of [-1,1]) {
                line(512+s*70,512,512+s*20,512,ink,5);
                line(512+s*20,512,512,529,ink,5);
            }
            text("IAS",104,454,28,ink); text(round(speed),104,520,53,ink);
            text("ALT",917,454,28,ink); text(round(alt),917,520,43,ink);
            text("VS "+round(vs/10)*10,882,603,31,ink);
            text(heading(hdg)+"°",512,85,50,ink);
            for(let a=-10;a<=10;a++) {
                const n=round(hdg)+a,x=512+(n-hdg)*fx*deg;
                line(x,113,x,n%5?123:138,ink,3);
                if(n%5===0) text(heading(n),x,166,27,ink);
            }
            if(ra<2500) text("RA "+Math.max(0,round(ra)),512,928,38,ink);
            if(read("STALL WARNING","bool")) text("STALL",512,285,60,ink);
            if(read("AUTOPILOT MASTER","bool")) text("AP",123,270,36,ink);
        }
        switch (Number(this.urlConfig.index)) {
            case 4:
                hud();
                break;
            case 1:
                primary();
                break;
            case 2:
                guidance();
                break;
            case 3:
                if(bus(1)) {
                    screen(5,2,250,165,()=>fms(1));
                    screen(821,593,200,203,()=>radio(1));
                }
                if(bus(2)) {
                    screen(264,2,249,165,()=>fms(2));
                    screen(620,593,200,203,()=>radio(2));
                }
                break;
        }
    }
}
registerInstrument("bsb-q400-panel",BSBQ400Panel);
