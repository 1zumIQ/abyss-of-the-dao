"""Moves things by their weight: rigid bodies in Blender, which calculates and renders nothing.

    blender -b --factory-startup --python-exit-code 1 -P kit/physics.py -- WONDER

`loose.pkl` among what the programs of the wonder have made says how each thing lies until it is let go, and what
pushes it or stands in its way. Writes `moved.npz` beside that, with where each is (`place`) and how it is turned
(`turn`: w, x, y, z) in every frame. It ran with Blender 5.2.
"""

import pickle
import sys
from pathlib import Path

import numpy as np

# Blender has a Python of its own, which does not know the kit.
MADE = Path(__file__).resolve().parents[4] / ".daoyuan/world-map"
# Frames a second.
RATE = 60


def simulate(job: dict) -> dict[str, np.ndarray]:
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene, frames = bpy.context.scene, job["frames"]
    scene.render.fps = RATE
    scene.frame_start, scene.frame_end = 1, frames
    scene.gravity = 0, 0, -job["gravity"]
    bpy.ops.rigidbody.world_add()
    world = scene.rigidbody_world
    world.substeps_per_frame, world.solver_iterations = 8, 24
    world.point_cache.frame_start, world.point_cache.frame_end = 1, frames
    world.collection = bpy.data.collections.new("bodies")
    scene.collection.children.link(world.collection)

    def add(name: str, spots, triangles, kind: str, shape: str):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(spot) for spot in spots], [], [tuple(int(i) for i in face) for face in triangles])
        mesh.update()
        thing = bpy.data.objects.new(name, mesh)
        thing.rotation_mode = "QUATERNION"
        world.collection.objects.link(thing)
        bpy.context.view_layer.update()
        body = thing.rigid_body
        body.type, body.collision_shape = kind, shape
        body.use_margin, body.collision_margin = True, 0.015
        return thing, body

    def follow(thing, way: np.ndarray) -> None:
        for frame, row in enumerate(way):
            thing.location, thing.rotation_quaternion = row[:3], row[3:]
            thing.keyframe_insert("location", frame=frame + 1)
            thing.keyframe_insert("rotation_quaternion", frame=frame + 1)

    for i, solid in enumerate(job["pushes"]):
        thing, body = add(f"s{i}", solid["spots"], solid["triangles"], "PASSIVE", "MESH")
        body.kinematic, body.mesh_source = True, "BASE"
        body.friction, body.restitution = solid.get("friction", 0.40), 0
        body.collision_collections = [True] * 20
        thing.animation_data_create().action = bpy.data.actions.new(f"s{i}")
        follow(thing, solid["way"])
    things = {}
    for number, (i, clod) in enumerate(job["bodies"].items()):
        thing, body = add(f"b{number}", clod["hull"], [], "ACTIVE", "CONVEX_HULL")
        thing.location = clod["way"][0][:3]
        body.mass, body.friction, body.restitution = clod["mass"], clod.get("friction", 0.5), 0.02
        body.linear_damping, body.angular_damping = 0.06, clod["turns_slower"]
        body.use_deactivation = False
        # Only things of one kind push each other. One may be of several.
        body.collision_collections = [kind in np.atleast_1d(clod["kind"]) for kind in range(20)]
        # It goes its given way until it is let go.
        body.kinematic = True
        body.keyframe_insert("kinematic", frame=1)
        body.kinematic = False
        body.keyframe_insert("kinematic", frame=clod["free"] + 1)
        follow(thing, clod["way"][: clod["free"] + 1])
        things[i] = thing

    count = len(things) + len(job["given"])
    place, turn = np.zeros((count, frames, 3), np.float32), np.zeros((count, frames, 4), np.float32)
    for frame in range(frames):
        scene.frame_set(frame + 1)
        graph = bpy.context.evaluated_depsgraph_get()
        for i, thing in things.items():
            matrix = thing.evaluated_get(graph).matrix_world
            place[i, frame], turn[i, frame] = matrix.translation, matrix.to_quaternion()
    for i, way in job["given"].items():
        place[i], turn[i] = way[:, :3], way[:, 3:]
    return {"place": place, "turn": turn}


if __name__ == "__main__":
    folder = MADE / sys.argv[-1]
    moved = simulate(pickle.loads((folder / "loose.pkl").read_bytes()))
    np.savez(folder / "moved.npz", **moved)
    print(f"moved {len(moved['place'])} things through {moved['place'].shape[1]} frames")
