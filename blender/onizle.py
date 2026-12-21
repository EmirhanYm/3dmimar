# Parçaların toplu resmi: blender -b blender/parcalar.blend -P blender/onizle.py -- cikti.png [ad1 ad2 …]
import os
import sys

import bpy
import mathutils

args = sys.argv[sys.argv.index('--') + 1:]
out, names = os.path.abspath(args[0]), set(args[1:])
scene = bpy.context.scene
obs = [o for o in bpy.data.collections['Parcalar'].objects]
use = [o for o in obs if not names or o.name in names]
x = z = row = xmax = 0.
lim = 13 if len(use) > 12 else 7
for o in obs:
    o.hide_render = o not in use
for o in use:
    w, h, d = o['boy']
    if x + w > lim:
        x, z, row = 0., z + row + 1.3, 0.
    o.location = (x + w / 2, -z, 0)
    x += w + .45
    xmax, row = max(xmax, x), max(row, d + h * .5)
bpy.ops.mesh.primitive_plane_add(size=80)
fm = bpy.data.materials.new('zemin')
fm.use_nodes = True
fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.55, .54, .52, 1)
bpy.context.object.data.materials.append(fm)
for m in bpy.data.materials:                 # köşe rengini (pişirilmiş gölge) çarp
    if m is fm or not m.use_nodes:
        continue
    nt = m.node_tree
    inp = nt.nodes['Principled BSDF'].inputs['Base Color']
    mix, at = nt.nodes.new('ShaderNodeMix'), nt.nodes.new('ShaderNodeVertexColor')
    mix.data_type, mix.blend_type, at.layer_name = 'RGBA', 'MULTIPLY', 'Col'
    mix.inputs[0].default_value = 1
    if inp.links:
        nt.links.new(inp.links[0].from_socket, mix.inputs[6])
    else:
        mix.inputs[6].default_value = inp.default_value
    nt.links.new(at.outputs[0], mix.inputs[7])
    nt.links.new(mix.outputs[2], inp)
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes['Background']
bg.inputs[0].default_value, bg.inputs[1].default_value = (.75, .83, .95, 1), .8
sun = bpy.data.objects.new('Gunes', bpy.data.lights.new('Gunes', 'SUN'))
sun.data.energy, sun.data.angle, sun.rotation_euler = 3.2, .05, (.75, .25, .5)
scene.collection.objects.link(sun)
cam = bpy.data.objects.new('Kamera', bpy.data.cameras.new('Kamera'))
scene.collection.objects.link(cam)
scene.camera = cam
t = mathutils.Vector((xmax / 2, -z / 2, .4))
cam.location = t + mathutils.Vector((0, -20, 15))
cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type, cam.data.ortho_scale = 'ORTHO', max(xmax + 1, (z + 4) * 1.2)
scene.render.engine = 'CYCLES'
scene.render.resolution_x, scene.render.resolution_y = 1300, 950
scene.cycles.samples, scene.cycles.use_denoising = 16, True
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
