using UnrealBuildTool;

public class SingaporeRTXEditorTarget : TargetRules
{
	public SingaporeRTXEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("SingaporeRTX");
	}
}
