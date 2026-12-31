class BSBQ400Panel extends BaseInstrument {
    get templateID() { return "BSBQ400Panel"; }
    connectedCallback() {
        super.connectedCallback();
        this.ctx = this.querySelector("canvas").getContext("2d");
        this.last = -Infinity;
    }
    Update() {
        super.Update();
        const c = this.ctx, now = performance.now();
        if (!c || now - this.last < 50) return;
        this.last = now;
        const read = (name, unit="number") => SimVar.GetSimVarValue(name, unit);
        c.fillStyle = "black";
        c.fillRect(0,0,1024,1024);
        if (read("ELECTRICAL MAIN BUS VOLTAGE:1","volts") < 18) return;
        const green = "#51ff86", cyan = "#56e5ff", amber = "#ffbe46";
        function text(value,x,y,size=21,color="white") {
            c.fillStyle=color;
            c.font="bold "+size+"px monospace";
            c.textAlign="center";
            c.fillText(String(value),x,y);
        }
        function screen(x,y,w,h,render) {
            c.save();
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
        function pfd() {
            c.save();
            c.beginPath();
            c.rect(72,66,256,310);
            c.clip();
            c.translate(200,222);
            c.rotate(read("PLANE BANK DEGREES","radians"));
            c.translate(0,-read("PLANE PITCH DEGREES","degrees")*5);
            c.fillStyle="#1663ae"; c.fillRect(-500,-1000,1000,1000);
            c.fillStyle="#854620"; c.fillRect(-500,0,1000,1000);
            c.fillStyle="white";
            for (let n=-90;n<=90;n+=5) {
                const w=n===0?500:n%10===0?40:20;
                c.fillRect(-w,-5*n,w*2,2);
                if (n && n%10===0) text(Math.abs(n),-57,-5*n+6,15);
            }
            c.restore();
            c.fillStyle="yellow";
            c.fillRect(127,222,55,5); c.fillRect(218,222,55,5); c.fillRect(197,220,6,6);
            text("IAS",35,95,17,cyan); text(Math.round(speed),35,230,27);
            text("ALT",363,95,17,cyan); text(Math.round(alt/10)*10,363,230,21);
            text(read("AUTOPILOT MASTER","bool")?"AP":"",195,28,22,green);
            text(read("AUTOPILOT HEADING LOCK","bool")?"HDG":"",85,28,20,green);
            text(read("AUTOPILOT ALTITUDE LOCK","bool")?"ALT":"",302,28,20,green);
            text("HDG "+heading(hdg),200,416,31);
            text("VS "+Math.round(read("VERTICAL SPEED","feet per minute")/10)*10,305,463,19);
            text(Math.round(read("KOHLSMAN SETTING MB:1","millibars"))+" HPA",85,463,19,cyan);
        }
        function mfd() {
            text("NAV    "+heading(hdg)+"°",200,42,28,green);
            c.save(); c.translate(200,236);
            for (let a=0;a<360;a+=10) {
                c.save(); c.rotate((a-hdg)*Math.PI/180);
                c.fillStyle="white"; c.fillRect(-1,-160,2,10);
                if (a%30===0) text(a/10,0,-126,18);
                c.restore();
            }
            c.rotate((read("GPS WP BEARING","degrees")-hdg)*Math.PI/180);
            if (read("GPS IS ACTIVE FLIGHT PLAN","bool")) {
                c.fillStyle="#ff54df"; c.fillRect(-2,-131,4,235);
                text("▲",0,-100,23,"#ff54df");
            }
            c.restore();
            text("✈",200,246,34);
            text("GS "+Math.round(read("GPS GROUND SPEED","knots"))+" KT",200,437);
            text("WIND "+heading(read("AMBIENT WIND DIRECTION","degrees"))+" / "+Math.round(read("AMBIENT WIND VELOCITY","knots")),200,475,20,cyan);
        }
        function engines() {
            text("ENGINE",200,35,25,cyan);
            const rows=[["TRQ","TURB ENG MAX TORQUE PERCENT","percent"],["NP","PROP RPM","rpm"],
                ["ITT","TURB ENG ITT","celsius"],["NH","TURB ENG N2","percent"],
                ["FF","ENG FUEL FLOW PPH","pounds per hour"],["OIL","ENG OIL PRESSURE","psi"]];
            rows.forEach(([label,v,u],i)=>{
                text(label,200,85+48*i,22);
                for (let e=1;e<=2;e++) text(Math.round(read(v+":"+e,u)),e===1?69:331,85+48*i,30,green);
            });
            text("FUEL "+Math.round(read("FUEL TOTAL QUANTITY WEIGHT","pounds"))+" LB",200,384,23,cyan);
            text("FLAPS "+Math.round(flaps),96,435);
            text(gear>99?"DOWN":gear<1?"UP":"TRANSIT",305,435,22,gear>99?green:amber);
            if (read("STALL WARNING","bool")) text("STALL",200,485,26,"red");
            else if (read("BRAKE PARKING POSITION","bool")) text("PARK BRAKE",200,485,22,amber);
        }
        switch (Number(this.urlConfig.index)) {
            case 1:
                screen(2,0,401,513,pfd); screen(2,515,401,509,pfd);
                screen(405,1,364,468,mfd); screen(405,471,364,464,mfd);
                screen(772,1,242,312,engines);
                break;
            case 2:
                screen(2,728,243,293,pfd);
                screen(295,728,474,293,engines);
                break;
            case 3:
                for (const x of [620,821]) screen(x,593,199,203,()=>{
                    text("ACTIVE LEG",200,52,32,cyan);
                    text(read("GPS WP NEXT ID","string") || "NO ROUTE",200,160,36,green);
                    text(read("GPS WP DISTANCE","nautical miles").toFixed(1)+" NM",200,264,32);
                    text("BRG "+heading(read("GPS WP BEARING","degrees")),200,356,32);
                    text("GS "+Math.round(read("GPS GROUND SPEED","knots")),200,438,28);
                });
                break;
            case 4:
                text(Math.round(speed),226,500,54,green);
                text(heading(hdg),512,190,50,green);
                text(Math.round(alt),800,500,54,green);
                break;
        }
    }
}
registerInstrument("bsb-q400-panel",BSBQ400Panel);
