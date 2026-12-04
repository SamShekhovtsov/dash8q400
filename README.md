# Dash 8 Q400 — MSFS2024 source project

This is an authoring project, not a compiled or flyable aircraft package.
`common` holds the model and shared configuration; `presets/BeyondSkyBlue/Default`
holds the development variant. It is deliberately not selectable until the aircraft
configuration, native gauges, systems, behaviors, sound and simulator tests are complete.

Source MDLs: `W:\Projects\AAAviation\Dash8Q400source\SimObjects\Airplanes\mjc8q400\model`.
Authoring root: `W:\Projects\AAAviation\dash8Q400`.
Build root: `W:\Projects\AAAviation\dash8Q400build`.
The project output and SDK intermediate paths point only to that dedicated build root.
Continuous builds use the shared BeyondSkyBlue service and FIFO queue. The Q400
profile uses MSFS2024 at `W:\FlightSimulation\MSFS24 SDK` and deploys only to
`W:\msfs24_community\beyondskyblue-dash8q400-2024`. Its staging, SDK jobs and outputs
remain under `dash8Q400build`; Saab packages and SDK output are not used.

Run `tools/prepare-dash8q400.py` from the BeyondSkyBlue repository to create this project
without overwriting existing authored files. Use the separate `BeyondSkyBlue.MdlToMsfs2024`
CLI to export each original MDL to `common/model/dash8q400_exterior.gltf` and
`common/model/dash8q400_interior.gltf`. The CLI writes model XML and SHA-256 provenance.
`model.cfg` selects the original full interior; the no-wing-views MDL is an optional
variant, not a substitute for it.

The first texture set uses Texture.Common with Texture.ANA overrides, explicitly recorded
by the preparation tool. Other liveries can be added later. Legacy bump/PBR maps need
channel-aware conversion; unresolved references fail export. Geometry-only mode is
available for diagnostics and is recorded as such in output provenance.

For source animation that contains shear, default conversion fails with its node,
track and frame. `--static-pose` exports the exact frame-zero authoring geometry,
retains the original keys in node metadata and marks the glTF/provenance explicitly.
Such output still requires an animation port; it is not an animated aircraft model.
The continuous pipeline rejects static-pose exports. It regenerates source models
from immutable original inputs and requires the reviewed native asset contract
`pipeline/native-assets.json` before SDK compilation or deployment. See
`docs/multi-aircraft-build-pipeline.md` in the BeyondSkyBlue exporter repository.

Required next SDK gates: schema/glTF validation; native configuration and behavior binding;
MSFS2024 SDK compilation; compiled package validation; simulator appearance and interaction
tests. No MSFS2020 compiler may be substituted. No deployment is performed by these tools.

SDK references consulted on 2026-12-03:
- https://docs.flightsimulator.com/msfs2024/retail/models-and-textures/msfs-2024-gltf-format/
- https://docs.flightsimulator.com/msfs2024/retail/models-and-textures/plugins/gltf-schemas/
- https://docs.flightsimulator.com/msfs2024/retail/content-configuration/modular-simobjects/modular-simobject-project-structure/
- https://docs.flightsimulator.com/msfs2024/retail/content-configuration/models/model-xml-properties/
- https://docs.flightsimulator.com/msfs2024/retail/sdk-tools/package-tool/package-tool-xml-properties/
