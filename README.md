# Dash 8 Q400 for MSFS2024

Development sources for the BeyondSkyBlue aircraft. Use the dash8q400 profile of the BeyondSkyBlue continuous build service. The service checks out both Git commits, fingerprints the original aircraft, regenerates both animated models and validates their glTF resources. The model files in this checkout are historical authoring previews. The service replaces them in the isolated workspace.

The SDK EFB API is bundled from the installed MSFS24 SDK during the build. The flight desk shows live mass, fuel, estimated endurance and configuration checks. The fourth instrument renders the captain HUD on a separate collimated combiner. Select HUD on the captain PFD to toggle it. The initial geometry is based on the pilot camera and needs in-sim alignment checks.

## SDK and library checks

The service regenerates the geometry, verifies every interior animation has a behavior and validates the final glTF. The interior provenance file classifies bindings as simulator events, local controls or indicators. Local controls include selectors and guards whose animation is implemented even where equipment behind the control remains unavailable. Button IDs inferred from mesh position need visual confirmation.

Run `python pipeline/dynamics.py` for static checks of lift, engine power and ground support. The clean lift curve interpolates the supplied JSBSim wing tables. Full flap lift uses the combined Fowler flap contributions. Reference speeds are 1 g estimates at 55,000 lb, sea level. The checks do not model dynamic handling, CG as a percentage of mean aerodynamic chord, or measured stall speeds.

## Cockpit checks

Run `node pipeline/test-panel.cjs` for the offline checks. These use synthetic SimVars and canvas calls. They do not test the simulator's material binding, mouse hit regions, physical alignment or flight dynamics.

- Energize the DC buses. Verify the PFDs, MFDs, clocks, navigation and radio displays on their respective sides. The engine and standby displays should remain available with either side powered.
- Change all three barometer settings independently. Verify the speed reference, decision height, heading, course, flight director, radio altitude and selected altitude against simulator values.
- Change MFD mode to inspect electrical and gear status. The lower strips show control positions on the left and hydraulic pressures on the right. Test map range and individual dimmers.
- Load a simulator flight plan. Check the active leg, then click the right or left half of either FMS display to cycle through navigation, position, fuel and flight plan pages independently. On FPL, use the top arrows to leave the page. Endurance and next-leg fuel estimates assume constant current flow and exclude reserves.
- On FPL, select SYNC. Use TYPE to enter a unique facility identifier, then DONE. FROM and TO set the endpoints. UP and DN select a leg. INS inserts before it, DEL removes an enroute leg, DTO starts direct-to and CXL cancels direct-to. Review the pending edit, then EXEC or CLR. Verify the result against the simulator. Ambiguous identifiers are rejected. Use PROC to select a SID, STAR or APP from the corresponding airport. Browse with PREV and NEXT, then SEL and EXEC. Select RWY or TRANS after executing the procedure. DROP followed by EXEC requests removal. SYNC after any unconfirmed change. Airways, holds, duplicate-fix resolution and auto-import of procedure constraints remain open.
- On VNAV, select the fix with UP or DN. TYPE the crossing altitude in feet, then DONE, ALT and EXEC. UNSET and EXEC remove it. These targets are local and clear on route changes. Use + and - to adjust the 2–4 degree descent path. Check required rate, top of descent and deviation. VS requests a single rate transfer only with airborne AP and vertical speed mode already engaged, preselected altitude matching the target and approach modes inactive. It does not engage or continuously fly a vertical profile.
- In SYS mode click the upper MFD to cycle electrical, fuel/APU, air/pressurization and status pages. Cabin temperature is estimated. The FDR holds up to 600 samples in memory. Fuel transfer checks bus power and available capacity, and waits for the other pump switch to turn off before reversing.
- Check the shared bleed source, cabin pressure, trim, anti-ice, external power and light controls with the simulator's variable inspector. The two bleed switches drive a shared native manifold. Electrical loads and cabin pressure parameters are initial estimates. Each build records unmatched animation groups in its model provenance files.
- On each radio screen, use the wheel on the left or right half of a VHF or VOR cell for whole or fractional tuning. Click the cell to transfer standby to active. Check each simulator radio for the expected change.
- Test AP, yaw damper, heading, NAV, ALT and VS on the guidance panel. Confirm actual mode changes in the simulator. Display clicks depend on cockpit UV hit testing and remain unverified in MSFS2024.

The behavior generator binds matched MDL tracks after verifying the exported XML digest. It retains the original digest alongside the bound model digest. Use left click or wheel up to increase and right click or wheel down to decrease on two-direction controls. Select an engine before operating the starter. The simulated bus must be energized. HF and auxiliary audio, weather radar returns, independent AC distribution, emergency equipment, mechanical disconnects and some test switches have partial or selector-only behavior.

The native configuration uses supplied JSBSim inertias, wing area, mass and engine power as initial references. Contact geometry, coefficients, propeller settings and electrical loads require flight testing. Sound uses procedural PCM loops generated by pipeline/sound.py. Run that script only to regenerate the checked-in loops.

Before considering the aircraft flyable, verify cockpit alignment, powered and unpowered displays, both engine starts, propeller and fuel controls, ground handling, takeoff, climb, navigation, approach, landing and shutdown in MSFS2024. Package validation alone cannot demonstrate those behaviors.
