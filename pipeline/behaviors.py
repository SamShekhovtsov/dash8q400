"""Bind actual exporter clip names and durations to MSFS model behaviors."""
import hashlib
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

rules = {}

def bind(key, fraction, click=None, down=None):
    rules[key] = (fraction, click, down)

def switch(key, simvar, event):
    bind(key, f'(A:{simvar}, Bool)', f'1 (>K:{event})')

def axis(key, simvar, reverse=False):
    bind(key, f'(A:{simvar}, Position) {"-0.5" if reverse else "0.5"} * 0.5 +')

for i, side in enumerate(['LEFT', 'RIGHT'], 1):
    axis('FC_AILERON_'+side, 'AILERON POSITION', i == 2)
    axis('FC_ELEVATOR_'+side, 'ELEVATOR POSITION')
    axis('FC_COLUMN_'+side, 'ELEVATOR POSITION')
    axis('FC_PEDALS_'+side, 'RUDDER POSITION')
    bind('FC_FLAPS_'+side, f'(A:TRAILING EDGE FLAPS {side} PERCENT, Percent Over 100)')
    for suffix in ['I','O']:
        bind('FC_SPOILER_'+side[0]+suffix, f'(A:SPOILERS {side} POSITION, Percent Over 100)')
    bind('FC_GEAR_POS_'+side, f'(A:GEAR {side} POSITION, Percent Over 100)')
    bind('FC_GEAR_DOOR_POS_'+side, f'(A:GEAR {side} POSITION, Percent Over 100) pi * sin')
    bind('Q400_'+side+'_WHEEL', f'(A:{side} WHEEL ROTATION ANGLE, Radians) 6.283185 /')
    bind(f'PROP_{side}_BLADES_ANGLE', f'(A:PROP BETA:{i}, Degrees) 14 + 94 /')
    bind(f'PROP_{side}_DISK_VISUAL_ANGLE', f'(A:PROP ROTATION ANGLE:{i}, Radians) 6.283185 /')
    bind(f'Q400_POWER_LEVER_{i}', f'(A:GENERAL ENG THROTTLE LEVER POSITION:{i}, Percent) 25 + 125 /',
         f'1 (>K:THROTTLE{i}_INCR)', f'1 (>K:THROTTLE{i}_DECR)')
    bind(f'Q400_COND_LEVER_{i}', f'(A:GENERAL ENG MIXTURE LEVER POSITION:{i}, Percent Over 100)',
         f'1 (>K:MIXTURE{i}_INCR)', f'1 (>K:MIXTURE{i}_DECR)')
    switch(f'OHD_DC_CNTRL_PNL_GEN{i}_SW', f'GENERAL ENG GENERATOR SWITCH:{i}', f'TOGGLE_ALTERNATOR{i}')
    switch(f'OHD_AICE_PITOT_{i}_SW', 'PITOT HEAT', 'PITOT_HEAT_TOGGLE')
    bind(f'GS_HDG{i}_KNOB_ANGLE','(A:AUTOPILOT HEADING LOCK DIR, Degrees) 360 /',
         '1 (>K:HEADING_BUG_INC)','1 (>K:HEADING_BUG_DEC)')
    bind(f'MAIN_INDX{i}_QNH_KNOB_ANGLE',f'(A:KOHLSMAN SETTING MB:{i}, Millibars) 20 % 20 /',
         f'{i} (>K:KOHLSMAN_INC)',f'{i} (>K:KOHLSMAN_DEC)')

axis('FC_RUDDER','RUDDER POSITION')
axis('FC_NOSE_WHEEL_STEERING','RUDDER POSITION')
bind('FC_GEAR_NOSE','(A:GEAR CENTER POSITION, Percent Over 100)')
bind('FC_GEAR_DOOR_POS_NOSE','(A:GEAR CENTER POSITION, Percent Over 100) pi * sin')
bind('Q400_FWD_WHEEL','(A:CENTER WHEEL ROTATION ANGLE, Radians) 6.283185 /')
bind('MAIN_GEAR_HANDLE_POS','(A:GEAR HANDLE POSITION, Bool)',
     '(L:BSB_Q4_GEAR_INHIBIT, Bool) ! (A:GEAR HANDLE POSITION, Bool) or if{ 1 (>K:GEAR_TOGGLE) }')
bind('Q400_FLAP_POS','(A:FLAPS HANDLE INDEX, Number) 4 /','1 (>K:FLAPS_INCR)','1 (>K:FLAPS_DECR)')
switch('OHD_DC_CNTRL_PNL_MASTER_SW','ELECTRICAL MASTER BATTERY:1','TOGGLE_MASTER_BATTERY')
for i, key in enumerate(['MAIN','AUX'],1):
    bind('OHD_DC_CNTRL_PNL_'+key+'_SW',f'(A:ELECTRICAL MASTER BATTERY:{i}, Bool)',f'{i} (>K:TOGGLE_MASTER_BATTERY)')
switch('OHD_EXT_LIGHTS_L_APPR_SW','LIGHT LANDING','LANDING_LIGHTS_TOGGLE')
switch('OHD_EXT_LIGHTS_L_TAXI_SW','LIGHT TAXI','TOGGLE_TAXI_LIGHTS')
switch('OHD_EXT_LT_POS_SW','LIGHT NAV','TOGGLE_NAV_LIGHTS')
switch('OHD_EXT_LT_ACOL_SW','LIGHT BEACON','TOGGLE_BEACON_LIGHTS')
bind('GS_ALTSEL_KNOB_ANGLE','(A:AUTOPILOT ALTITUDE LOCK VAR, Feet) 1000 % 1000 /',
     '100 (>K:AP_ALT_VAR_INC)','100 (>K:AP_ALT_VAR_DEC)')
bind('Q400_AP_DISENGAGE_KNOB','(A:AUTOPILOT MASTER, Bool) !','1 (>K:AUTOPILOT_OFF)')
bind('OHD_ENGSTART_SELECT_SW','(L:BSB_Q4_START, Number) 1 + 2 /',
     '1 (>L:BSB_Q4_START, Number)','-1 (>L:BSB_Q4_START, Number)')
bind('OHD_ENG_START_BUTTON','(A:GENERAL ENG STARTER:1, Bool) (A:GENERAL ENG STARTER:2, Bool) or',
     '(A:ELECTRICAL MAIN BUS VOLTAGE:1, Volts) 18 > if{ '
     '(L:BSB_Q4_START, Number) -1 == if{ 1 (>K:TOGGLE_STARTER1) } '
     '(L:BSB_Q4_START, Number) 1 == if{ 1 (>K:TOGGLE_STARTER2) } }')
for key in ['Q400_HUD','Q400_SIDE_TABLET','Q400_SIDE_RIGHT_TABLET','Q400_SUN_SHIELD_LEFT','Q400_SUN_SHIELD_RIGHT']:
    bind(key,f'(L:BSB_{key}, Bool)',f'(L:BSB_{key}, Bool) ! (>L:BSB_{key}, Bool)')

def selector(key, name, limit, step=1):
    var = f'L:BSB_Q4_{name}, Number'
    bind(key, f'({var}) {limit} /',
         f'({var}) {step} + {limit} min (>{var})',
         f'({var}) {step} - 0 max (>{var})')

def toggle(key, name):
    var = f'L:BSB_Q4_{name}, Bool'
    bind(key, f'({var})', f'({var}) ! (>{var})')

for i, seat in enumerate(['CPT','FO'], 1):
    selector(f'MAIN_INDX{i}_DH_KNOB_ANGLE', f'DH{i}', 2500, 10)
    selector(f'MAIN_INDX{i}_SPDBUG_KNOB_ANGLE', f'SPEED{i}', 300)
    selector(f'PED_{seat}_RANGE_KNOB', f'RANGE{i}', 6)
    for display in ['PFD','MFD']:
        selector(f'PED_{seat}_{display}_BRT_KNOB', f'{display}{i}', 10)
    toggle('PED_MFD1_MODE' if i==1 else 'PFD_MFD2_MODE', f'SYS{i}')
    toggle(f'GS_CLK{i}_SELECTOR_POS', f'TIME{i}')
    bind(f'GS_CLK{i}_ARROW_POS', '(E:ZULU TIME, Seconds) 60 % 60 /')
    bind(f'PED_{seat}_NAV_SRC_LFT_KNOB', f'(A:NAV OBS:{i}, Degrees) 360 /',
         f'1 (>K:VOR{i}_OBI_INC)', f'1 (>K:VOR{i}_OBI_DEC)')
    switch(f'PED_{seat}_NAV_SRC_RGT_KNOB', 'GPS DRIVES NAV1', 'TOGGLE_GPS_DRIVES_NAV1')
    com = 'COM' if i==1 else 'COM2'
    bind(f'RADIO{i}_CENTRAL_KNOB', f'(A:COM STANDBY FREQUENCY:{i}, MHz) 1 %',
         f'1 (>K:{com}_RADIO_FRACT_INC)', f'1 (>K:{com}_RADIO_FRACT_DEC)')
    for receiver in (1,2):
        for label, radio in [('VHF','COM'),('VOR','NAV')]:
            prefix = 'COM' if radio=='COM' and receiver==1 else f'{radio}{receiver}'
            bind(f'RADIO{i}_{label}{receiver}_KNOB',
                 f'(A:{radio} STANDBY FREQUENCY:{receiver}, MHz) 10 % 10 /',
                 f'1 (>K:{prefix}_RADIO_WHOLE_INC)', f'1 (>K:{prefix}_RADIO_WHOLE_DEC)')

selector('PED_ED_BRT','ED',10)
bind('MAIN_STBY_QNH_KNOB_ANGLE', '(A:KOHLSMAN SETTING MB:3, Millibars) 20 % 20 /',
     '3 (>K:KOHLSMAN_INC)', '3 (>K:KOHLSMAN_DEC)')

# Native MSFS controls. A single bleed manifold is shared by both engine feeds.
for key, variable, event in [
    ('OHD_DC_CNTRL_PNL_EXTPWR_SW','EXTERNAL POWER ON:1','TOGGLE_EXTERNAL_POWER'),
    ('OHD_EXT_LT_LOGO_SW','LIGHT LOGO','LOGO_LIGHTS_TOGGLE'),
    ('OHD_EXT_LT_WING_SW','LIGHT WING','WING_LIGHTS_TOGGLE'),
    ('OHD_PNL_LIGHTS_DOME_SW','LIGHT CABIN:1','TOGGLE_CABIN_LIGHTS'),
    ('OHD_PNL_LIGHTS_STORM_SW','LIGHT PANEL','PANEL_LIGHTS_TOGGLE'),
    ('OHD_EMER_LT_FASTEN_BELTS_SW','CABIN SEATBELTS ALERT SWITCH','CABIN_SEATBELTS_ALERT_SWITCH_TOGGLE'),
    ('OHD_EMER_LT_NO_SMOKING_SW','CABIN NO SMOKING ALERT SWITCH','CABIN_NO_SMOKING_ALERT_SWITCH_TOGGLE'),
    ('OHD_AICE_AFRAME_MODE_KNOB_ANGLE','STRUCTURAL DEICE SWITCH','TOGGLE_STRUCTURAL_DEICE'),
    ('OHD_AICE_AFRAME_PROPTIMER_KNOB_ANGLE','PROP DEICE SWITCH:1','TOGGLE_PROPELLER_DEICE'),
    ('OHD_AICE_ENG_INTAKE_REF_SW','ENG ANTI ICE:1','ANTI_ICE_TOGGLE'),
    ('OHD_CAB_MAN_OFF_SW','PRESSURIZATION DUMP SWITCH','PRESSURIZATION_PRESSURE_DUMP_SWITCH'),
    ('GS_ANTISKID_SW','ANTISKID BRAKES ACTIVE','ANTISKID_BRAKES_TOGGLE'),
    ('GS_SPOILERS_SW','SPOILERS ARMED','SPOILERS_ARM_TOGGLE'),
    ('MAIN_ALTERNATE_STATIC_POS','ALTERNATE STATIC SOURCE OPEN','ALTERNATE_STATIC_SRC_TOGGLE'),
]:
    switch(key,variable,event)

bind('OHD_WSHIELD_HEAT_KNOB_ANGLE','(A:WINDSHIELD DEICE SWITCH, Bool)',
     '1 (>K:WINDSHIELD_DEICE_ON)','1 (>K:WINDSHIELD_DEICE_OFF)')
bind('OHD_CAB_ALT_LDG_ALT_KNOB','(A:PRESSURIZATION CABIN ALTITUDE GOAL, Feet) 14000 /',
     '1 (>K:PRESSURIZATION_PRESSURE_ALT_INC)','1 (>K:PRESSURIZATION_PRESSURE_ALT_DEC)')
bind('OHD_PRESSPNL_LDGALT_IND_ANGLE','(A:PRESSURIZATION CABIN ALTITUDE GOAL, Feet) 14000 /')
bind('OHD_PRESSCOMP_CABALT_IND_ANGLE','(A:PRESSURIZATION CABIN ALTITUDE, Feet) 50000 /')
bind('OHD_PRESSCOMP_RATE_IND_ANGLE','(A:PRESSURIZATION CABIN ALTITUDE RATE, Feet per minute) 6000 / 0.5 +')
bind('OHD_PRESSCOMP_DIFF_IND_ANGLE','(A:PRESSURIZATION PRESSURE DIFFERENTIAL, Psi) 10 /')
bind('OHD_AIR_COND_BLEED_KNOB','(A:BLEED AIR SOURCE CONTROL, Enum) 3 /',
     '1 (>K:BLEED_AIR_SOURCE_CONTROL_INC)','1 (>K:BLEED_AIR_SOURCE_CONTROL_DEC)')
for i in (1,2):
    closed = f'L:BSB_Q4_BLEED_CLOSED{i}, Bool'
    bind(f'OHD_AIR_COND_BLEED{i}_SW', f'({closed}) !',
         f'({closed}) ! (>{closed}) ({closed}) (L:BSB_Q4_BLEED_CLOSED{3-i}, Bool) and '
         'if{ 1 } els{ 3 } (>K:BLEED_AIR_SOURCE_CONTROL_SET)')
    bind(f'GS_CRS{i}_KNOB_ANGLE', f'(A:NAV OBS:{i}, Degrees) 360 /',
         f'1 (>K:VOR{i}_OBI_INC)', f'1 (>K:VOR{i}_OBI_DEC)')
    bind(f'GS_NAV{i}_KNOB_ANGLE', f'(A:NAV STANDBY FREQUENCY:{i}, MHz) 1 %',
         f'1 (>K:NAV{i}_RADIO_FRACT_INC)', f'1 (>K:NAV{i}_RADIO_FRACT_DEC)')
for part, tuning in [('HI','WHOLE'),('LOW','FRACT')]:
    bind('PED_COM1_FREQ_'+part, '(A:COM STANDBY FREQUENCY:1, MHz) 10 % 10 /',
         f'1 (>K:COM_RADIO_{tuning}_INC)',f'1 (>K:COM_RADIO_{tuning}_DEC)')
for trim, key in [('AILERON','PED_TRIM_AILERON_SW'),('RUDDER','PED_TRIM_RUDDER_KNOB')]:
    pos=f'(A:{trim} TRIM PCT, Percent Over 100) 0.5 * 0.5 +'
    bind(key,pos,f'1 (>K:{trim}_TRIM_RIGHT)',f'1 (>K:{trim}_TRIM_LEFT)')
    bind(f'Q400_{trim}_TRIM_IND_ANGLE',pos)
bind('Q400_ELEVATOR_TRIM_IND_ANGLE','(A:ELEVATOR TRIM PCT, Percent Over 100) 0.5 * 0.5 +')
bind('GS_PITCH_WHEEL_ANGLE','(A:AUTOPILOT VERTICAL HOLD VAR, Feet per minute) 8000 / 0.5 +',
     '1 (>K:AP_VS_VAR_INC)','1 (>K:AP_VS_VAR_DEC)')
toggle('OHD_EMER_LT_CAUT_TEST_SW','LAMP_TEST')
toggle('OHD_PFD_ALT_UNITS_SW','METRIC')

switch('lever_parking_brake','BRAKE PARKING POSITION','PARKING_BRAKES')
bind('Q400_STEERING_TILLER','(A:RUDDER POSITION, Position) 0.5 * 0.5 +')
bind('PLANE_HEADING_DEGREES_GYRO','(A:PLANE HEADING DEGREES GYRO, Degrees) 360 /')
bind('PLANE_PITCH_DEGREES','(A:PLANE PITCH DEGREES, Degrees) 180 / 0.5 +')
bind('PLANE_BANK_DEGREES','(A:PLANE BANK DEGREES, Degrees) 360 / 0.5 +')
for side in ('LEFT','RIGHT'):
    bind('FC_WHEEL_'+side, f'(A:{side} WHEEL ROTATION ANGLE, Radians) 6.283185 /')
selector('OHD_WSHIELD_WIPER_KNOB_ANGLE','WIPER',2)
for i, blade in enumerate(['Q400_WIPER_ANGLE','Q400_WIPER_RIGHT_ANGLE'],1):
    bind(blade, f'(A:ELECTRICAL MAIN BUS VOLTAGE:{i}, Volts) 18 > (L:BSB_Q4_WIPER, Number) 0 > and '
         'if{ (E:ABSOLUTE TIME, Seconds) 6.283185 % (L:BSB_Q4_WIPER, Number) 4 * * cos -0.5 * 0.5 + } els{ 0 }')
    bind(f'OHD_ENGSTART_IGN{i}_KNOB_SW', f'(A:TURB ENG IGNITION SWITCH:{i}, Bool)',
         f'1 (>K:TURBINE_IGNITION_SWITCH_SET{i})',f'0 (>K:TURBINE_IGNITION_SWITCH_SET{i})')
    bind(f'OBS_VHF{i}_PB',f'(A:COM RECEIVE:{i}, Bool)',f'(A:COM RECEIVE:{i}, Bool) ! (>K:COM{i}_RECEIVE_SELECT)')
    toggle(f'MAIN_INDX{i}_DH_MDA_SW',f'MDA{i}')
    for label,radio in [('VHF','COM'),('VOR','NAV'),('ADF','ADF')]:
        if radio=='ADF' and i==2:
            continue  # ADF2 is absent from this aircraft configuration.
        prefix='ADF' if radio=='ADF' else f'{radio}{i}'
        for key in ([f'OBS_{label}{i}_VOL_KNOB'] +
                    (['RADIO1_ADF1_KNOB','RADIO2_ADF1_KNOB'] if radio=='ADF' else [])):
            bind(key,f'(A:{radio} VOLUME:{i}, Percent Over 100)',
                 f'1 (>K:{prefix}_VOLUME_INC)',f'1 (>K:{prefix}_VOLUME_DEC)')
    bind(f'SIDE_PNL_FO_DEICE{i}_IND_ANGLE',f'(A:PROP DEICE SWITCH:{i}, Bool)')
for key in ['OVH_GUARD_EXT_APU','OVH_GUARD_EXT_BGAFT','OVH_GUARD_EXT_BGFWD',
            'PED_ALT_FTHR_ONE_GUARD','PED_ALT_FTHR_TWO_GUARD','Q400_ALT_LG_EXT_COVER',
            'Q400_LG_DN_SEL_INH_GUARD','Q400_PITOT_ISOL_VALVE_GUARD','SPNL_FORWARD_OUTFLOW_VALVE_GUARD']:
    toggle(key,key)
bind('Q400_ALT_LG_EXT_HANDLE','(A:GEAR EMERGENCY HANDLE POSITION, Bool)',
     '(L:BSB_Q4_Q400_ALT_LG_EXT_COVER, Bool) if{ 1 (>K:GEAR_EMERGENCY_HANDLE_TOGGLE) }')

from cockpit import control, install
install(bind, toggle, selector)


def apply(path):
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    xml = path.with_suffix('.xml')
    proof = path.with_suffix('.provenance.json')
    record = json.loads(proof.read_text(encoding='utf-8-sig'))
    source = next(item for item in record['files'] if Path(item['path']).resolve()==xml.resolve())
    digest = lambda: hashlib.sha256(xml.read_bytes()).hexdigest().upper()
    if digest()!=source['sha256']:
        raise ValueError('Model XML changed after export')
    model = ET.parse(xml)
    root = model.getroot()
    if root.find('Behaviors') is not None:
        raise ValueError('Expected a freshly exported model')
    behaviors = ET.SubElement(root,'Behaviors')
    ET.SubElement(behaviors,'Include',ModelBehaviorFile=r'Asobo\Generic\Index.xml')
    used = set()
    for n, clip in enumerate(data['animations']):
        name = clip['extras']['legacyAnimationNames'][0]
        key = control(name)
        if key not in rules:
            continue
        fraction, click, down = rules[key]
        target = clip['channels'][-1]['target']['node']
        node = data['nodes'][target]
        length = round(data['accessors'][clip['samplers'][0]['input']]['max'][0]*clip['extras']['framesPerSecond'],3)
        if length <= 0:
            continue
        comp = ET.SubElement(behaviors,'Component',ID=f'BSB_{key}_{n}',Node=node['name'])
        template = ET.SubElement(comp,'UseTemplate',Name='ASOBO_GT_Anim_Code')
        ET.SubElement(template,'ANIM_NAME').text = clip['name']
        ET.SubElement(template,'ANIM_LENGTH').text = str(length)
        ET.SubElement(template,'ANIM_CODE').text = f'{fraction} 0 max 1 min {length} *'
        if click:
            mouse = ET.SubElement(comp,'UseTemplate',Name='ASOBO_GT_MouseRect')
            ET.SubElement(mouse,'NODE_ID').text = node['name']
            ET.SubElement(mouse,'CURSOR').text = 'Hand'
            ET.SubElement(mouse,'MOUSEFLAGS').text = 'LeftSingle+WheelUp+WheelDown+RightSingle' if down else 'LeftSingle'
            ET.SubElement(mouse,'CALLBACKCODE').text = (
                f"(M:Event) 'WheelDown' scmp 0 == (M:Event) 'RightSingle' scmp 0 == or if{{ {down} }} els{{ {click} }}"
                if down else click)
        used.add(key)
    required = {'FC_FLAPS_LEFT','FC_AILERON_RIGHT','FC_GEAR_NOSE'}
    required |= {'MAIN_GEAR_HANDLE_POS','OHD_ENG_START_BUTTON','Q400_POWER_LEVER_1'} if 'interior' in path.name else {'FC_RUDDER','FC_ELEVATOR_LEFT'}
    if 'interior' in path.name:
        required.update(['lever_parking_brake','OHD_ENGSTART_IGN1_KNOB_SW','OHD_ENGSTART_IGN2_KNOB_SW','PED_MFD1_MODE','PFD_MFD2_MODE','PED_ED_BRT','MAIN_STBY_QNH_KNOB_ANGLE'])
        for i in (1,2):
            required.update([f'RADIO{i}_CENTRAL_KNOB',f'GS_CLK{i}_SELECTOR_POS',
                             f'MAIN_INDX{i}_DH_KNOB_ANGLE',f'MAIN_INDX{i}_SPDBUG_KNOB_ANGLE'])
    if required-used:
        raise ValueError(f'Missing critical animations {required-used}')
    record['unboundAnimationKeys'] = sorted({
        control(a['extras']['legacyAnimationNames'][0])
        for a in data['animations']} - used)
    if 'interior' in path.name and record['unboundAnimationKeys']:
        raise ValueError(f"Unmapped cockpit controls: {record['unboundAnimationKeys']}")
    if 'interior' in path.name and len(behaviors.findall('Component')) != len(data['animations']):
        raise ValueError('Interior clip count differs from generated behaviors')
    record['controlKinds'] = {
        key: ('indicator' if not rules[key][1] else 'simulator' if '>K:' in rules[key][1] else 'local')
        for key in sorted(used)}
    ET.indent(model)
    model.write(xml, encoding='utf-8', xml_declaration=True)
    record['unboundModelXmlSha256'] = source['sha256']
    source['sha256'] = digest()
    record['behaviorKeys'] = sorted(used)
    proof.write_text(json.dumps(record,indent=2),encoding='utf-8')
    print(path.name, len(used), 'control groups,',len(behaviors.findall('Component')), 'bound clips')

if __name__ == '__main__':
    from airframe import prepare
    from dynamics import verify
    verify()
    folder = Path(__file__).resolve().parents[1]/'PackageSources/SimObjects/Airplanes/beyondskyblue_dash8q400/common/model'
    for kind in ('exterior','interior'):
        prepare(folder/f'dash8q400_{kind}.gltf')
        apply(folder/f'dash8q400_{kind}.gltf')
