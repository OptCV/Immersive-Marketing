# AUREL product fixtures

These original GLB 2.0 models were prepared as lightweight test products for the supplied campaign. Each uses static mesh geometry, including the packaging typography, and six materials. No external images, scripts, decoder dependencies, lights or cameras are required. The finish is intentionally opaque and polished. Optical transmission, physical refraction, fluid simulation and full commercial product matching are outside these fixtures.

| Asset | Dimensions in mm, width × height × depth | Triangles | Why use it |
| --- | --- | --- | --- |
| [aurel-gold.glb](aurel-gold.glb) | 70.42 × 115.61 × 40.067 | 10,928 | Faceted silhouette, amber finish and ribbed brass cap |
| [aurel-blue.glb](aurel-blue.glb) | 82 × 109.61 × 58.95 | 13,118 | Round body, cool finish and different shadow footprint |

The models use meters with the base at y = 0 and front toward +Z. Keep all component nodes together. All visible type travels with the bottle. Lettering was converted to geometry from Liberation Serif and Jost. Font files are not needed by the models. The monitor's marketing headline and call to action remain separate in Studio.

The [proof](AUREL_Model_Proof.png) was rendered in Blender 4.3.2 after reimport. Lighting, plinths, background and camera belong to the proof scene. Expect different reflections in a browser. The [inventory](../examples/model-inventory.json) records local bounds, byte counts and checksums. Structural checks and a Blender round trip were performed. Run the full Khronos validator and verify the target renderer during import acceptance.
