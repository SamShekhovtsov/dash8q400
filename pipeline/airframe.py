"""Apply the Q400 datum correction and fit a captain-side HUD combiner."""
import hashlib
import json
from pathlib import Path
import struct


def combiner(doc, binary):
    def append(table, item):
        doc[table].append(item)
        return len(doc[table])-1

    def accessor(values, width, indices=False):
        binary.extend(bytes(-len(binary) % 4))
        raw = struct.pack('<' + ('H' if indices else 'f') * len(values), *values)
        view = append('bufferViews', dict(buffer=0, byteOffset=len(binary),
                                         byteLength=len(raw), target=34963 if indices else 34962))
        binary.extend(raw)
        return append('accessors', dict(bufferView=view, componentType=5123 if indices else 5126,
                       count=len(values)//width, type='SCALAR' if indices else f'VEC{width}',
                       min=[min(values[i::width]) for i in range(width)],
                       max=[max(values[i::width]) for i in range(width)]))

    # +X to port, +Y up, +Z forward. Centre on cameras.cfg pilot eye, 0.55 m ahead.
    attributes = dict(POSITION=accessor([.16,.13,0, -.16,.13,0, -.16,-.13,0, .16,-.13,0],3),
                      NORMAL=accessor([0,0,-1]*4,3),
                      TEXCOORD_0=accessor([0,0,1,0,1,1,0,1],2))
    material = append('materials',dict(name='q400hud', doubleSided=True, alphaMode='BLEND',
                      pbrMetallicRoughness=dict(baseColorFactor=[1,1,1,1],metallicFactor=0,roughnessFactor=1)))
    primitive = dict(attributes=attributes, indices=accessor([0,2,1,0,3,2],1,True), material=material)
    mesh = append('meshes',dict(name='HUD_Combiner',primitives=[primitive]))
    node = append('nodes',dict(name='HUD_Combiner', mesh=mesh,translation=[.502,.61,12.27],
                  extensions={'ASOBO_unique_id':{'id':'q400_hud_combiner'}}))
    doc['scenes'][0]['nodes'].append(node)
    doc['buffers'][0]['byteLength'] = len(binary)


def prepare(path):
    proof = path.with_suffix('.provenance.json')
    record = json.loads(proof.read_text(encoding='utf-8-sig'))
    files = {Path(f['path']).resolve():f for f in record['files']}
    buf = path.with_suffix('.bin')
    def digest(p):
        return hashlib.sha256(p.read_bytes()).hexdigest().upper()
    for p in (path,buf):
        if files[p]['sha256'] != digest(p):
            raise ValueError(f'Unverified model input {p}')
    doc = json.loads(path.read_text(encoding='utf-8-sig'))
    root, frame = doc['nodes'][:2]
    for node in (root,frame):
        if any(abs(x-y)>1e-5 for x,y in zip(node['rotation'],[.70710678,0,0,.70710678])):
            raise ValueError('Q400 MDL reference frame changed')
    # The MDL already carries an X rotation. Swap legacy world Y/Z once
    # at the common parent of rigid parts and skin joints, retaining port X.
    del root['rotation']
    root['scale'] = [1,1,-1]
    if 'interior' in path.name:
        binary = bytearray(buf.read_bytes())
        combiner(doc,binary)
        buf.write_bytes(binary)
    path.write_text(json.dumps(doc,separators=(',',':')),encoding='utf-8')
    for p in (path,buf):
        files[p]['exportSha256'] = files[p]['sha256']
        files[p]['sha256'] = digest(p)
    proof.write_text(json.dumps(record,indent=2),encoding='utf-8')
