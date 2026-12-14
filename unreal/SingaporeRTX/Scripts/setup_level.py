"""Monte (ou remet à jour) le niveau /Game/Maps/Singapore : jalon 1 de SPEC §9.

Idempotent : relancer le script ne duplique rien, il réapplique les réglages.
Lancement sans ouvrir l'éditeur :
  UnrealEditor-Cmd.exe <projet>.uproject -run=pythonscript -script=<ce fichier> -unattended
"""
import unreal

MAP = "/Game/Maps/Singapore"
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
    set_props(tiles, create_physics_meshes=True, georeference=geo)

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

    # Post-process global (exposition auto bornée pour garder une nuit lisible).
    post = ensure(unreal.PostProcessVolume, "GlobalPostProcess")
    set_props(post, unbound=True)
    settings = post.get_editor_property("settings")
    set_props(settings,
              override_auto_exposure_min_brightness=True, auto_exposure_min_brightness=-2.0,
              # Plage couverte par Lumen : voir r.EyeAdaptation.CachedLightingPreExposure (DefaultEngine.ini).
              override_auto_exposure_max_brightness=True, auto_exposure_max_brightness=14.0)
    set_props(post, settings=settings)

    # Le token est retiré avant la sauvegarde par ASingaporeGoogleTiles::PreSave.
    level_editor.save_current_level()
    log("niveau enregistré : " + MAP)


setup()
