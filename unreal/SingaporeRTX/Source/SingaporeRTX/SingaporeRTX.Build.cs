using UnrealBuildTool;

public class SingaporeRTX : ModuleRules
{
	public SingaporeRTX(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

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
