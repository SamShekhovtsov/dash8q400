"""Q400-specific legacy control assignments. Do not synthesize unknown keys."""
import re

GROUPS = {'MAINPANEL_PUSHBUTTONS','PEDESTAL_PUSHBUTTONS',
          'OHD_APU_PUSHBUTTONS','OHD_AICE_DOOR_PUSHBUTTONS'}


def control(name):
    raw = name.removeprefix('custom_anim_')
    group = re.sub(r'_\d+$', '', raw)
    return raw if group in GROUPS else group


def install(bind, toggle, selector):
    # Engine intake doors and DC auxiliary pumps are individual pushbuttons.
    for i in (1,2):
        bind(f'OHD_AICE_DOOR_PUSHBUTTONS_{96+i}',f'(A:ENG ANTI ICE:{i}, Bool)',
             f'1 (>K:ANTI_ICE_TOGGLE_ENG{i})')
        pump = f'(A:GENERAL ENG FUEL PUMP SWITCH:{i}, Bool)'
        bind(f'PEDESTAL_PUSHBUTTONS_{169+i}',pump,f'{pump} ! (>K:ELECT_FUEL_PUMP{i}_SET)')
        bind(f'OHD_AC_CTRL_GEN{i}_SW',f'(A:GENERAL ENG GENERATOR SWITCH:{i}, Bool)',
             f'1 (>K:TOGGLE_ALTERNATOR{i})')
        bind(f'OHD_FIRE_ENG{i}_PULL_HANDLE',f'(A:GENERAL ENG FUEL VALVE:{i}, Bool) !',
             f'1 (>K:TOGGLE_FUEL_VALVE_ENG{i})')
        bind(f'OHD_FIRE_ENG{i}_EXTH_SW',f'(L:BSB_Q4_BOTTLE{i}, Bool)',
             f'(A:GENERAL ENG FUEL VALVE:{i}, Bool) ! (L:BSB_Q4_BOTTLE{i}, Bool) ! and '
             f'if{{ 1 (>L:BSB_Q4_BOTTLE{i}, Bool) {i}{i} (>K:EXTINGUISH_ENGINE_FIRE) }}')
        toggle(f'OHD_AIR_COND_PACKS{i}_SW',f'PACK_OFF{i}')
        selector(f'PED_{"CPT" if i==1 else "FO"}_WX_BRT_KNOB',f'WX_DIM{i}',10)

    bind('OHD_APU_PUSHBUTTONS_112','(L:BSB_Q4_APU_PWR, Bool)',
         '(L:BSB_Q4_APU_PWR, Bool) if{ 1 (>K:APU_OFF_SWITCH) 0 (>L:BSB_Q4_APU_PWR, Bool) } '
         'els{ (A:SIM ON GROUND, Bool) (A:ELECTRICAL MAIN BUS VOLTAGE:1, Volts) 18 > and '
         'if{ 1 (>L:BSB_Q4_APU_PWR, Bool) } }')
    bind('OHD_APU_PUSHBUTTONS_113','(A:APU PCT RPM, Percent Over 100)',
         '(L:BSB_Q4_APU_PWR, Bool) (A:SIM ON GROUND, Bool) and '
         '(A:ELECTRICAL MAIN BUS VOLTAGE:1, Volts) 18 > and if{ 1 (>K:APU_STARTER) }')
    for number, variable, event in [(114,'APU GENERATOR SWITCH:1','APU_GENERATOR_SWITCH_TOGGLE'),
                                    (115,'APU BLEED PRESSURE RECEIVED BY ENGINE:1','APU_BLEED_AIR_SOURCE_TOGGLE')]:
        bind(f'OHD_APU_PUSHBUTTONS_{number}',f'(A:{variable}, Bool)' if number==114 else f'(A:{variable}, Psi) 0 >',
             f'(A:APU PCT RPM, Percent) 95 > if{{ 1 (>K:{event}) }}')

    for key,var,event in [
        ('OHD_AC_CTRL_EXT_PWR_SW','EXTERNAL POWER ON:1','TOGGLE_EXTERNAL_POWER'),
        ('OHD_DC_CNTRL_PNL_STB_SW','ELECTRICAL MASTER BATTERY:3','TOGGLE_MASTER_BATTERY'),
        ('OHD_AICE_PITOT_STBY_SW','PITOT HEAT','PITOT_HEAT_TOGGLE'),
        ('OHD_AICE_BOOT_AIR_SW','STRUCTURAL DEICE SWITCH','TOGGLE_STRUCTURAL_DEICE'),
        ('OHD_WDO_HEAT_SW','WINDSHIELD DEICE SWITCH','WINDSHIELD_DEICE_TOGGLE'),
        ('OHD_EXT_LIGHTS_L_FLARE_SW','LIGHT LANDING','LANDING_LIGHTS_TOGGLE'),
        ('Q400_EMER_HATCH','EXIT OPEN:0','TOGGLE_AIRCRAFT_EXIT'),
        ('MAIN_GEAR_HORN_SW','GEAR WARNING','GEAR_HORN_CUTOUT'),
    ]:
        bind(key,f'(A:{var}, Bool)',f'{3 if key.endswith("STB_SW") else 1} (>K:{event})')
    bind('Q400_CONTROL_LOCK','(L:BSB_Q4_GUST, Bool)',
         '(A:SIM ON GROUND, Bool) if{ (L:BSB_Q4_GUST, Bool) ! (>L:BSB_Q4_GUST, Bool) }')
    for key,var in [('Q400_LAND_LTST','LIGHT LANDING'),('Q400_LIGHTTAXI','LIGHT TAXI'),
                    ('MAIN_GEAR_LOCK_POS','SIM ON GROUND'),('Q400_MAN_GEAR_EXT_READY','GEAR EMERGENCY HANDLE POSITION')]:
        bind(key,f'(A:{var}, Bool)')
    for key in ('Q400_ALT_LG_FLOOR_HANDLE','Q400_MAN_GEAR_EXT_HANDLE'):
        bind(key,'(A:GEAR EMERGENCY HANDLE POSITION, Bool)',
             '(L:BSB_Q4_Q400_ALT_LG_EXT_COVER, Bool) (A:GEAR EMERGENCY HANDLE POSITION, Bool) ! and '
             'if{ 1 (>K:GEAR_EMERGENCY_HANDLE_TOGGLE) }')
    for key in ['INTAKES','WINGS','NO_DEICE']:
        bind('Q400_ICING_LEVEL_'+key,'(A:STRUCTURAL ICE PCT, Percent Over 100)')
    bind('AIRCRAFT_WIND_Z','(A:AIRCRAFT WIND Z, Knots) 120 / 0.5 +')
    bind('Q400_GFORCE_FPS','(A:G FORCE, GForce) 1 + 5 /')
    bind('OHD_ACONDPNL_DUCTTEMP_IND_ANGLE','(L:BSB_Q4_DUCT, Number) 20 + 100 /')
    bind('OHD_CAB_ALT_FWD_OUTFLOW_KNOB','(A:PRESSURIZATION CABIN ALTITUDE RATE, Feet per minute) 6000 / 0.5 +',
         '1 (>K:PRESSURIZATION_CLIMB_RATE_INC)','1 (>K:PRESSURIZATION_CLIMB_RATE_DEC)')
    bind('SPNL_FWD_OUTFLOW_VALVE','(A:PRESSURIZATION DUMP SWITCH, Bool)',
         '(L:BSB_Q4_SPNL_FORWARD_OUTFLOW_VALVE_GUARD, Bool) if{ 1 (>K:PRESSURIZATION_PRESSURE_DUMP_SWITCH) }')
    bind('OHD_DC_CNTRL_PNL_TIE_SW','1 (>A:BUS LOOKUP INDEX, Number) (A:BUS CONNECTION ON:2, Bool)','1 2 (>K:2:ELECTRICAL_BUS_TO_BUS_CONNECTION_TOGGLE)')
    bind('OHD_DC_CNTRL_PNL_RESET_SW','(L:BSB_Q4_DC_RESET, Bool)',
         '(L:BSB_Q4_DC_RESET, Bool) ! (>L:BSB_Q4_DC_RESET, Bool)')
    # RPN step through left, off and right. Never energise both transfer pumps.
    bind('PED_FUEL_TRANSFER_SWITCH','(L:BSB_Q4_XFER, Number) 1 + 2 /',
         '(L:BSB_Q4_XFER, Number) 1 + 1 min (>L:BSB_Q4_XFER, Number)',
         '(L:BSB_Q4_XFER, Number) 1 - -1 max (>L:BSB_Q4_XFER, Number)')
    # Numbered pushbuttons share group names but have separate model tracks.
    for number, name in {
        36:'WARN_ACK',37:'CAUT_ACK',47:'CAUT_ACK',48:'WARN_ACK',
        38:'GEAR_TEST',39:'GEAR_MUTE',40:'GEAR_CHECK',
        41:'CLOCK_RUN1',42:'CLOCK_RESET1',43:'CLOCK_RUN2',44:'CLOCK_RESET2',
        45:'CLOCK_MODE1',46:'CLOCK_MODE2',49:'FD_SOURCE',50:'AP_SYNC',
        51:'VNAV_HIDE',52:'NAV_SIDE'
    }.items():
        toggle(f'MAINPANEL_PUSHBUTTONS_{number}',name)
    for number, name in {
        172:'PFD_TEST',173:'SIDE_LIGHT',174:'SIDE_CALL',175:'MTOP',
        176:'RDC_NP',177:'MCL',178:'MCR',179:'ALT_FEATHER1',180:'AUTO_FEATHER',181:'ALT_FEATHER2'
    }.items():
        toggle(f'PEDESTAL_PUSHBUTTONS_{number}',name)

    for key,name in {
        'CPT_CONS_LDG_FLAP_INH_GUARD':'FLAP_GUARD','MAIN_GPWS_FLAP_SLCTR_POS':'FLAP_35',
        'OHD_AIR_COND_RECIRC_SW':'RECIRC','OHD_CAB_ALT_MODE_SW':'CAB_MANUAL',
        'OHD_EMER_LT_ARM_SW':'EMER_ARM','OHD_FDR_MODE_SW':'FDR_OFF',
        'OHD_FDR_GNDTEST_SW':'FDR_TEST','OHD_FIRE_BAGGAGE_TEST_SW':'BAG_TEST',
        'OHD_FIRE_TEST_DETECTION_SW':'FIRE_TEST','PED_PITCH_HANDLE':'PITCH_DISC',
        'PED_ROLL_DISC_HANDLE':'ROLL_DISC','Q400_LEVER_ANTIMIST':'MIST',
        'Q400_LOW_VENT_HANDLE':'VENT','Q400_LG_DNLOCK_VER_SWITCH':'GEAR_VERIFY',
        'SIDE_PNL_ADC_TEST':'ADC_TEST','SIDE_PNL_INPH_XMIT':'INPH',
        'SIDE_PNL_PROP_OSG':'OSG_TEST','SIDE_PNL_STALL_WARN_TEST':'STALL_TEST',
        'SIDE_PNL_STEERING':'STEERING_OFF','SIDE_PNL_TO_WARN':'TO_TEST'
    }.items():
        toggle(key,name)
    bind('Q400_LG_DN_SEL_INH_SWITCH','(L:BSB_Q4_GEAR_INHIBIT, Bool)',
         '(L:BSB_Q4_Q400_LG_DN_SEL_INH_GUARD, Bool) if{ (L:BSB_Q4_GEAR_INHIBIT, Bool) ! (>L:BSB_Q4_GEAR_INHIBIT, Bool) }')
    for key,name,limit in [
        ('EFIS_ADC_SRC','ADC_SRC',2),('EFIS_ATTHDG_SRC','AHRS_SRC',2),
        ('OHD_AICE_AFRAME_MAN_KNOB_ANGLE','BOOT_ZONE',5),
        ('OHD_AIR_COND_GAUGE_KNOB','DUCT_SEL',2),
        ('OHD_AIR_COND_TEMP_CABIN_KNOB','CAB_TEMP',12),('OHD_AIR_COND_TEMP_FCOMP_KNOB','FLT_TEMP',12),
        ('OHD_EMER_LT_CAUT_BRT_SW','CAUT_DIM',2),('PED_COM1_MODE_KNOB','COM_MODE',2),
        ('PED_IRS_KNOB','IRS',3),('PED_WR_GAIN','GAIN',10),('PED_WR_TILT','TILT',30),
        ('PED_WR_MODE','RADAR',4),('seatFO','SEAT2',10),('seatKVS','SEAT1',10)
    ]:
        selector(key,name,limit)
    bind('SIDE_PNL_FO_OXYGEN_IND_ANGLE','(L:BSB_Q4_OXYGEN_PSI, Number) 2000 /')
    for j,key in enumerate(['OHD_PNL_LIGHTS_CENTER_KNOB_ANGLE','OHD_PNL_LIGHTS_ENGPNL_KNOB_ANGLE',
                            'OHD_PNL_LIGHTS_GLARESHIELD_KNOB_ANGLE','OHD_PNL_LIGHTS_OVHD_KNOB_ANGLE',
                            'SIDE_PNL_CIRC_BRK_LT','SIDE_PNL_FLT_PNL_BRT','SIDE_PNL_FO_CIRC_BRK_LT',
                            'SIDE_PNL_FO_FLT_PNL_BRT'],1):
        var=f'(A:LIGHT POTENTIOMETER:{j}, Percent)'
        bind(key,var+' 100 /',f'{var} 5 + 100 min (>K:LIGHT_POTENTIOMETER_{j}_SET)',
             f'{var} 5 - 0 max (>K:LIGHT_POTENTIOMETER_{j}_SET)')
    for j,light in enumerate(['HALL','MAP_LEFT','MAP_RIGHT','PILOT_LEFT','PILOT_RIGHT'],2):
        bind('Q400_LT_'+light+'_SW',f'(A:LIGHT CABIN:{j}, Bool)',f'{j} (>K:TOGGLE_CABIN_LIGHTS)')

    # Each station has a separate audio mixer. HF and auxiliary buses have
    # physical selector state only until an audio source is installed.
    for prefix in ['OBS','RADIO1','RADIO2']:
        suffix='VOL_KNOB' if prefix=='OBS' else 'KNOB'
        for channel in ['ADF2','AUX1','AUX2','DME1','DME2','HF','MKR']:
            key=f'{prefix}_{channel}_{suffix}'
            if channel=='ADF2':
                bind(key,'(A:ADF VOLUME:2, Percent Over 100)','1 (>K:ADF2_VOLUME_INC)','1 (>K:ADF2_VOLUME_DEC)')
            else:
                selector(key,f'{prefix}_{channel}',10)
        toggle(prefix+'_BOOM_MASK_SW',prefix+'_MASK')
        if prefix=='OBS':
            selector('OBS_INT_VOL_KNOB','OBS_INT',10)
            for switch in ['AUX1_PB','AUX2_PB','HF_PB','INT_PB','INT_RAD_SW','VOR_MLS_SW']:
                toggle('OBS_'+switch,'OBS_'+switch)
        else:
            for switch in ['HOT_MIC_SW','NORM_EMER_SW']:
                toggle(prefix+'_'+switch,prefix+'_'+switch)
            for knob in ['SERV_INT','SPKR']:
                selector(prefix+'_'+knob+'_KNOB',prefix+'_'+knob,10)
            selector(prefix+'_SRC_SELECTOR',prefix+'_SRC',2)
