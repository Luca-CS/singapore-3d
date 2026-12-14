using UnrealBuildTool;

public class SingaporeRTXTarget : TargetRules
{
	public SingaporeRTXTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("SingaporeRTX");
	}
}
