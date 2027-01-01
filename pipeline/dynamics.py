"""Static Q400 reference checks. This is not an MSFS dynamics integrator."""
from configparser import ConfigParser
from math import isclose, pi, radians, sqrt
from pathlib import Path

CONFIG = Path(__file__).resolve().parents[1]/'PackageSources/SimObjects/Airplanes/beyondskyblue_dash8q400/common/config'
# MJC8Q4.xml CLwbh1/2, degrees and dimensionless coefficient, through stall.
POLAR = [(-16,-1.348),(-8,-.5731),(-6,-.3478),(-4,-.124),(-2,.09825),(0,.3218),
         (2,.5458),(4,.7691),(8,1.167),(9,1.25),(10,1.325),(12,1.46),
         (14,1.377),(16,1.336),(18,1.26233),(20,1.19917),(22,1.11939),
         (24,1.03039),(26,.93996),(28,.85266),(30,.77097),(32,.69698),
         (34,.63012),(36,.57118),(38,.51898),(40,.47313)]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def config(name):
    cfg = ConfigParser(interpolation=None)
    with (CONFIG / name).open(encoding='utf-8-sig') as stream:
        cfg.read_file(stream)
    return cfg


def verify():
    model = config('flight_model.cfg')
    engine = config('engines.cfg')
    mass, aero = model['WEIGHT_AND_BALANCE'], model['AERODYNAMICS']
    area = model.getfloat('AIRPLANE_GEOMETRY', 'wing_area')
    points = [tuple(map(float,v.split(':'))) for v in aero['lift_coef_aoa_table'].split(',')]
    check(2 <= len(points) <= 47 and all(a[0] < b[0] for a,b in zip(points,points[1:])), 'Invalid lift polar')
    for deg, value in POLAR:
        check(any(abs(x-radians(deg))<1e-5 and abs(y-value)<1e-5 for x,y in points), f'Lift mismatch at {deg} deg')
    peak = max(y for x,y in points)
    # Each wing uses 4 * .13 for full flap deflection in CLdF3L/R.
    flap = aero.getfloat('lift_coef_flaps')
    check(isclose(peak,1.46) and isclose(flap,2*4*.13) and area==679, 'Lift reference changed')
    stations = [list(map(float,mass[f'station_load.{i}'].split(',')[:3]))
                for i in range(mass.getint('max_number_of_stations'))]
    empty = mass.getfloat('empty_weight')
    limit = mass.getfloat('max_gross_weight')
    fuel = [list(map(float,model['FUEL'][k].split(','))) for k in ('LeftMain','RightMain')]
    check(fuel[0][1]==-fuel[1][1] and fuel[0][3:]==fuel[1][3:], 'Asymmetric main tanks')
    gear = [list(map(float,model['CONTACT_POINTS'][f'point.{i}'].split(',')[:9])) for i in range(3)]
    check(gear[1][2]==-gear[2][2] and gear[1][1]==gear[2][1], 'Main gear asymmetric')
    for load in ([],stations):
        for fill in (0,.5,1):
            tanks = [(tank[3]*6.7*fill,tank[0],tank[1]) for tank in fuel]
            weight = empty + sum(w for w,x,y in load+tanks)
            moment = empty*float(mass['empty_weight_CG_position'].split(',')[0])
            cg = (moment+sum(w*x for w,x,y in load+tanks))/weight
            check(weight<=limit and gear[1][1]<cg<gear[0][1], 'Static load outside mass or support envelope')
    turbine = engine['TURBOPROP_ENGINE']
    rpm = engine.getfloat('TURBINEENGINEDATA','rated_N2_rpm') / engine.getfloat('PROPELLER','gear_reduction_ratio')
    hp = turbine.getfloat('maximum_torque')*rpm*2*pi/33000
    check(isclose(hp,turbine.getfloat('rated_shaft_hp'),rel_tol=.002), 'Torque and rated power disagree')
    for weight in (45000,55000,limit):
        speeds = [sqrt(2*weight/(.0023769*area*cl))/1.68781 for cl in (peak,peak+flap)]
        print(f'{weight:.0f} lb, 1g sea-level lift estimate (kt), clean {speeds[0]:.1f}, full flap {speeds[1]:.1f}')
    print(f'Q400 static checks passed, {rpm:.1f} rpm, {hp:.1f} shaft hp')


if __name__ == '__main__':
    verify()
