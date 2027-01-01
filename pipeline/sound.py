"""Generate repeatable non-musical PCM loops and bind them to simulator RPM."""
import math
import random
import struct
import wave
from pathlib import Path
from xml.etree import ElementTree as ET

def generate(folder):
    folder.mkdir(parents=True, exist_ok=True)
    root = ET.Element('SoundInfo', Version='1.0')
    group = ET.SubElement(root, 'SimVarSounds')
    for index in (1, 2):
        for kind, variable, units, limit in [('prop','PROP RPM','RPM',1020), ('core','TURB ENG N1','PERCENT',100)]:
            name = f'q400_{kind}_{index}'
            rng = random.Random(name)
            noise = 0
            data = bytearray()
            for i in range(48000*2):
                t = math.tau*i/48000
                noise = noise*.91 + rng.uniform(-1,1)*.09
                if kind == 'prop':
                    # Six blades at 1020 RPM, with shaft-rate modulation.
                    x = (math.sin(102*t)+.38*math.sin(204*t)+.15*math.sin(306*t))*(.8+.2*math.sin(17*t))+1.6*noise
                else:
                    x = .25*math.sin(912*t)+.11*math.sin(1824*t)+2*noise+.22*rng.uniform(-1,1)
                data.extend(struct.pack('<h',round(8500*x)))
            with wave.open(str(folder/(name+'.wav')), 'wb') as stream:
                stream.setparams((1,2,48000,0,'NONE','not compressed'))
                stream.writeframes(data)
            slot = index if kind=='prop' else index+2
            sound = ET.SubElement(group,'Sound',WwiseData='false',WwiseEvent=f'custom_sound_{slot:02}',
                FileName=name,Continuous='true',SimVar=variable,Units=units,Index=str(index),FullScaleDistance='10')
            ET.SubElement(sound,'Range',LowerBound='1')
            for tag,values in [('PitchCurve',[.25,.55,1]),('VolumeCurve',[0,18,65 if kind=='prop' else 35])]:
                curve = ET.SubElement(sound,tag,SimVar=variable,Units=units,Index=str(index))
                for fraction,value in zip([0,.55,1],values):
                    ET.SubElement(curve,'Point',SimValue=str(fraction*limit),Output=str(value))
    # Non-musical warning loops. Smooth each pulse at both ends.
    for slot, (key, hz, period, duration) in enumerate([
            ('bell', 840, .5, .32), ('horn', 490, .25, .18), ('chime', 660, 1, .55)], 5):
        name = 'q400_' + key
        data = bytearray()
        for i in range(48000):
            t = (i / 48000) % period
            envelope = max(0, min(1, t * 125, (duration - t) * 50))
            if key != 'horn':
                envelope *= math.exp(-6*t)
            phase = math.tau*hz*t
            data.extend(struct.pack('<h', round(8200*envelope*(math.sin(phase)+.25*math.sin(2*phase)))))
        with wave.open(str(folder/(name+'.wav')), 'wb') as stream:
            stream.setparams((1,2,48000,0,'NONE','not compressed'))
            stream.writeframes(data)
        sound = ET.SubElement(group, 'Sound', WwiseData='false', WwiseEvent=f'custom_sound_{slot:02}',
                              FileName=name, Continuous='true', LocalVar='BSB_Q4_'+key.upper())
        ET.SubElement(sound, 'Range', LowerBound='0.5')
    ET.indent(root)
    ET.ElementTree(root).write(folder/'sound.xml',encoding='utf-8',xml_declaration=True)

if __name__ == '__main__':
    generate(Path(__file__).resolve().parents[1]/'PackageSources/SimObjects/Airplanes/beyondskyblue_dash8q400/common/sound')
