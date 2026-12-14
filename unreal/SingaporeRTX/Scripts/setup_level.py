"""Monte (ou remet à jour) le niveau /Game/Maps/Singapore : jalons 1 et 3 de SPEC §9.

Idempotent : relancer le script ne duplique rien, il réapplique les réglages.
Lancement sans ouvrir l'éditeur :
  UnrealEditor-Cmd.exe <projet>.uproject -run=pythonscript -script=<ce fichier> -unattended
"""
import os
import sys

import unreal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_street_materials  # noqa: E402

MAP = "/Game/Maps/Singapore"
NIGHT_MATERIAL_DIR, NIGHT_MATERIAL_NAME = "/Game/Materials", "PP_SingaporeNight"
ORIGIN_LON, ORIGIN_LAT, ORIGIN_HEIGHT = 103.8510, 1.2840, 0.0  # SPEC KICKOFF étape 1.3

level_editor = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def log(msg):
    unreal.log("[setup_level] " + msg)


def open_or_create_map():
    if unreal.EditorAssetLibrary.does_asset_exist(MAP):
        level_editor.load_level(MAP)
        log("niveau chargé")
    else:
        level_editor.new_level(MAP)
        log("niveau créé")


def ensure(cls, label, location=(0.0, 0.0, 0.0)):
    for actor in actors.get_all_level_actors():
        if actor.get_actor_label() == label:
            return actor
    actor = actors.spawn_actor_from_class(cls, unreal.Vector(*location), unreal.Rotator(0.0, 0.0, 0.0))
    actor.set_actor_label(label)
    log("ajouté : " + label)
    return actor


def component(actor, cls):
    return actor.get_component_by_class(cls)


def set_props(obj, **props):
    """Applique des propriétés ; un nom inconnu est signalé sans interrompre le script."""
    for name, value in props.items():
        try:
            obj.set_editor_property(name, value)
        except Exception as exc:  # noqa: BLE001 - on veut continuer quoi qu'il arrive
            unreal.log_warning("[setup_level] propriété ignorée %s.%s : %s" % (obj.get_class().get_name(), name, exc))


def enum_value(enum, *names):
    for name in names:
        if hasattr(enum, name):
            return getattr(enum, name)
    raise AttributeError("%s : aucune valeur parmi %s" % (enum, names))


def build_night_material():
    """Matériau de post-process de nuit (fenêtres + étoiles) autour de Shaders/PP_SingaporeNight.hlsl."""
    mel = unreal.MaterialEditingLibrary
    path = NIGHT_MATERIAL_DIR + "/" + NIGHT_MATERIAL_NAME
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        mat = unreal.EditorAssetLibrary.load_asset(path)
        mel.delete_all_material_expressions(mat)
    else:
        tools = unreal.AssetToolsHelpers.get_asset_tools()
        mat = tools.create_asset(NIGHT_MATERIAL_NAME, NIGHT_MATERIAL_DIR, unreal.Material, unreal.MaterialFactoryNew())

    set_props(mat, material_domain=unreal.MaterialDomain.MD_POST_PROCESS,
              # Avant la profondeur de champ, donc avant TSR : l'anticrénelage temporel lisse les
              # fenêtres procédurales (après TSR, elles scintillaient en mouvement).
              blendable_location=enum_value(unreal.BlendableLocation, "BL_SCENE_COLOR_BEFORE_DOF",
                                            "SCENE_COLOR_BEFORE_DOF", "BL_BEFORE_TRANSLUCENCY"))

    hlsl = unreal.Paths.combine([unreal.Paths.project_dir(), "Shaders", NIGHT_MATERIAL_NAME + ".hlsl"])
    with open(hlsl, encoding="utf-8") as f:
        code = f.read()

    custom = mel.create_material_expression(mat, unreal.MaterialExpressionCustom, -300, 0)
    custom.set_editor_property("code", code)
    custom.set_editor_property("description", "SingaporeNight")
    custom.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT3)
    names = ["SceneColor", "Normal", "Stencil", "Depth", "WorldPos", "CamVec",
             "NightFactor", "WindowIntensity", "StarIntensity", "GroundZ", "StarAngle", "StarAxis",
             "BaseColor", "CityAmbient"]
    inputs = []
    for name in names:
        custom_input = unreal.CustomInput()
        custom_input.set_editor_property("input_name", name)
        inputs.append(custom_input)
    custom.set_editor_property("inputs", inputs)

    y = [-600]

    def node(cls, **props):
        y[0] += 110
        expr = mel.create_material_expression(mat, cls, -800, y[0])
        for key, value in props.items():
            expr.set_editor_property(key, value)
        return expr

    sources = {
        "SceneColor": (node(unreal.MaterialExpressionSceneTexture, scene_texture_id=unreal.SceneTextureId.PPI_POST_PROCESS_INPUT0), "Color"),
        "Normal": (node(unreal.MaterialExpressionSceneTexture, scene_texture_id=unreal.SceneTextureId.PPI_WORLD_NORMAL), "Color"),
        "Stencil": (node(unreal.MaterialExpressionSceneTexture, scene_texture_id=unreal.SceneTextureId.PPI_CUSTOM_STENCIL), "Color"),
        "Depth": (node(unreal.MaterialExpressionSceneDepth), ""),
        "WorldPos": (node(unreal.MaterialExpressionWorldPosition), ""),
        "CamVec": (node(unreal.MaterialExpressionCameraVectorWS), ""),
        "BaseColor": (node(unreal.MaterialExpressionSceneTexture, scene_texture_id=unreal.SceneTextureId.PPI_BASE_COLOR), "Color"),
    }
    defaults = {"NightFactor": 0.0, "WindowIntensity": 1.2, "StarIntensity": 0.5, "GroundZ": 1200.0, "StarAngle": 0.0,
                "CityAmbient": 0.08}
    for name, value in defaults.items():
        sources[name] = (node(unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value), "")
    sources["StarAxis"] = (node(unreal.MaterialExpressionVectorParameter, parameter_name="StarAxis",
                                default_value=unreal.LinearColor(0.0, -1.0, 0.0, 0.0)), "")

    for name in names:
        expr, output = sources[name]
        if not mel.connect_material_expressions(expr, output, custom, name):
            unreal.log_warning("[setup_level] connexion impossible : " + name)
    mel.connect_material_property(custom, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    log("matériau de nuit construit : " + path)
    return mat


def setup():
    open_or_create_map()

    # Cesium déconseille les contrôles de limites du monde (le globe est immense).
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    set_props(world.get_world_settings(), enable_world_bounds_checks=False)

    # Géoréférence centrée sur Marina Bay ; l'acteur reste à l'origine Unreal.
    # Le tag DEFAULT_GEOREFERENCE est indispensable : sans lui, Cesium (et notre pawn, via
    # GetDefaultGeoreference) crée une autre géoréférence centrée par défaut sur Denver.
    geo = ensure(unreal.CesiumGeoreference, "CesiumGeoreference")
    geo.set_editor_property("tags", [unreal.Name("DEFAULT_GEOREFERENCE")])
    geo.set_origin_longitude_latitude_height(unreal.Vector(ORIGIN_LON, ORIGIN_LAT, ORIGIN_HEIGHT))
    for actor in actors.get_all_level_actors():
        if isinstance(actor, unreal.CesiumGeoreference) and actor != geo:
            log("géoréférence en double supprimée : " + actor.get_actor_label())
            actors.destroy_actor(actor)

    # Tuiles Google (asset ion 2275207) ; le token est lu par la classe C++ dans Secrets.local.ini.
    tiles_class = unreal.load_class(None, "/Script/SingaporeRTX.SingaporeGoogleTiles")
    tiles = ensure(tiles_class, "GoogleTiles")
    # Collisions double face : la couche rue trace vers le haut depuis sous le sol pour trouver
    # la chaussée sous les viaducs et les auvents (SPEC §4b).
    set_props(tiles, create_physics_meshes=True, georeference=geo, enable_double_sided_collisions=True)

    # Soleil réel (position calculée par Cesium) + Sky Atmosphere, heure de spawn 18:15 SGT.
    sun = ensure(unreal.CesiumSunSky, "CesiumSunSky")
    set_props(sun, time_zone=8.0, use_daylight_saving_time=False, solar_time=18.25)
    sun.update_sun()

    # Cumulus tropicaux volumétriques (altitudes en km).
    clouds = ensure(unreal.VolumetricCloud, "VolumetricCloud")
    set_props(component(clouds, unreal.VolumetricCloudComponent), layer_bottom_altitude=1.2, layer_height=6.0)

    # Brume humide.
    fog = ensure(unreal.ExponentialHeightFog, "ExponentialHeightFog")
    set_props(component(fog, unreal.ExponentialHeightFogComponent),
              fog_density=0.02, fog_height_falloff=0.05, enable_volumetric_fog=True)

    # Post-process global. Plancher d'exposition à EV100 1,5 : sans lui, l'œil virtuel s'adapte au
    # clair de lune (~0,1 cd/m²) et la nuit ressemble au jour ; avec, seules les zones éclairées ressortent.
    post = ensure(unreal.PostProcessVolume, "GlobalPostProcess")
    set_props(post, unbound=True)
    settings = post.get_editor_property("settings")
    set_props(settings,
              override_auto_exposure_min_brightness=True, auto_exposure_min_brightness=1.2,  # 1,5 avant la compensation −0,3 : même nuit
              # Plage couverte par Lumen : voir r.EyeAdaptation.CachedLightingPreExposure (DefaultEngine.ini).
              # Plafond à 16,5 : une rue en plein soleil est à EV100 15-16. À 14 l'exposition ne pouvait
              # pas descendre assez et le jour brûlait en blanc (docs/BUGS.md, groupe D). Compensation
              # −0,3 : les photos des tuiles contiennent déjà le soleil, on les rééclaire une seconde fois
              # (−0,7 rendait le ciel de 14 h presque crépusculaire).
              override_auto_exposure_max_brightness=True, auto_exposure_max_brightness=16.5,
              override_auto_exposure_bias=True, auto_exposure_bias=-0.3,
              # Flou de mouvement réduit : au niveau de la rue en vol, le défaut (0,5 ; 5 %) étalait
              # façades et enseignes (trajectoire de test, docs/BUGS.md).
              override_motion_blur_amount=True, motion_blur_amount=0.2,
              override_motion_blur_max=True, motion_blur_max=1.5)
    # Fenêtres procédurales et étoiles (jalon 3) ; ASingaporeEnvironment en fait une instance dynamique.
    blendable = unreal.WeightedBlendable()
    blendable.set_editor_property("weight", 1.0)
    blendable.set_editor_property("object", build_night_material())
    blendables = unreal.WeightedBlendables()
    blendables.set_editor_property("array", [blendable])
    set_props(settings, weighted_blendables=blendables)
    set_props(post, settings=settings)

    # Matériaux de la couche rue (jalons 5 à 9), chargés par chemin à l'exécution.
    build_street_materials.build_all()

    # Le token est retiré avant la sauvegarde par ASingaporeGoogleTiles::PreSave.
    level_editor.save_current_level()
    log("niveau enregistré : " + MAP)


setup()
