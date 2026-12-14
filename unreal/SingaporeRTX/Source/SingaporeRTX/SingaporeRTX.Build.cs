using UnrealBuildTool;

public class SingaporeRTX : ModuleRules
{
	public SingaporeRTX(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

		// Les en-têtes tiers de Cesium (nonstd/expected.hpp) incluent <windows.h> sans NOMINMAX :
		// en build jeu, les macros min/max cassaient alors les splines de GeometryCore.
		PrivateDefinitions.Add("NOMINMAX=1");

		PublicDependencyModuleNames.AddRange(new string[]
		{
			"Core",
			"CoreUObject",
			"Engine",
			"InputCore",
			"RHI",
			"RenderCore",
			"EnhancedInput",
			"CesiumRuntime",
			"Json",
			"JsonUtilities",
			"ProceduralMeshComponent",
			"MeshDescription",
			"StaticMeshDescription",
			"Slate",
			"SlateCore",
			"UMG"
		});
	}
}
