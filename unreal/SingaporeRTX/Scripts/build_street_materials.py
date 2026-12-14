"""Matériaux de la couche rue (/Game/Singapore/Materials/M_SG_*), construits en code.

Aucune texture : tout est procédural (nœuds Custom en HLSL), pour rester sans dépendance Fab.
Les maillages viennent de Source/SingaporeRTX/SingaporeMeshes.cpp (UV0, UV1, couleurs de sommet,
données par instance). Appelé par setup_level.py ; idempotent.
"""
import unreal

DIR = "/Game/Singapore/Materials"
mel = unreal.MaterialEditingLibrary
MP = unreal.MaterialProperty


def log(msg):
    unreal.log("[street_materials] " + msg)


def new_material(name):
    path = DIR + "/" + name
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        mat = unreal.EditorAssetLibrary.load_asset(path)
        mel.delete_all_material_expressions(mat)
    else:
        tools = unreal.AssetToolsHelpers.get_asset_tools()
        mat = tools.create_asset(name, DIR, unreal.Material, unreal.MaterialFactoryNew())
    # Usages nécessaires en build packagée (les permutations de shader sont cuites d'avance).
    for prop in ("used_with_instanced_static_meshes", "used_with_static_lighting"):
        try:
            mat.set_editor_property(prop, prop == "used_with_instanced_static_meshes")
        except Exception:  # noqa: BLE001
            pass
    return mat


class Graph:
    def __init__(self, mat):
        self.mat = mat
        self.y = -800

    def node(self, cls, **props):
        self.y += 120
        expr = mel.create_material_expression(self.mat, cls, -900, self.y)
        for key, value in props.items():
            expr.set_editor_property(key, value)
        return expr

    def const3(self, r, g, b):
        return self.node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(r, g, b, 1.0))

    def const(self, v):
        return self.node(unreal.MaterialExpressionConstant, r=v)

    def custom(self, code, inputs, out=unreal.CustomMaterialOutputType.CMOT_FLOAT3):
        """inputs : liste de (nom, expression, sortie)."""
        expr = self.node(unreal.MaterialExpressionCustom)
        expr.set_editor_property("code", code)
        expr.set_editor_property("output_type", out)
        pins = []
        for name, _, _ in inputs:
            pin = unreal.CustomInput()
            pin.set_editor_property("input_name", name)
            pins.append(pin)
        expr.set_editor_property("inputs", pins)
        for name, source, output in inputs:
            if not mel.connect_material_expressions(source, output, expr, name):
                unreal.log_warning("[street_materials] connexion impossible : " + name)
        return expr

    def out(self, expr, prop, output=""):
        mel.connect_material_property(expr, output, prop)

    # Sources courantes
    def uv(self, index):
        return self.node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=index)

    def world_pos(self):
        return self.node(unreal.MaterialExpressionWorldPosition)

    def instance(self, index, default):
        expr = self.node(unreal.MaterialExpressionPerInstanceCustomData, data_index=index)
        try:
            expr.set_editor_property("const_default_value", default)
        except Exception:  # noqa: BLE001
            pass
        return expr


def finish(mat):
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)


def asphalt():
    """Chaussée : grain, usure au centre des voies, marquages de Singapour.
    UV0 = (0..1 en travers, distance en m) ; UV1 = (voies, signées si sens unique ; largeur en m)."""
    mat = new_material("M_SG_Asphalt")
    g = Graph(mat)
    uv0, uv1, wp = g.uv(0), g.uv(1), g.world_pos()
    marks = """
float lanes = max(abs(Info.x), 1.0);
bool oneway = Info.x < 0.0;
float w = max(Info.y, 2.0);
float x = UV.x * w;
float white = 0.0, yellow = 0.0;
// Lignes de rive jaunes (stationnement interdit), sur les rues assez larges.
if (w > 5.5) yellow = max(step(abs(x - 0.35), 0.05), step(abs(x - (w - 0.35)), 0.05));
float lw = w / lanes;
for (int i = 1; i < 8; i++)
{
    if (i >= lanes) break;
    float d = abs(x - i * lw);
    bool center = !oneway && abs(i - lanes * 0.5) < 0.01;
    float dash = center ? 1.0 : step(frac(UV.y / 12.0), 0.25);
    white = max(white, step(d, center ? 0.08 : 0.06) * dash);
}
return float3(white, yellow, 0.0);
"""
    m = g.custom(marks, [("UV", uv0, ""), ("Info", uv1, "")])
    colour = g.custom("""
float2 p = WP.xy / 100.0;
float n = frac(sin(dot(floor(p * 3.0), float2(12.9898, 78.233))) * 43758.5453);
float n2 = frac(sin(dot(floor(p / 6.0), float2(39.346, 11.135))) * 24634.6345);
float3 base = float3(0.048, 0.048, 0.052) * (0.85 + 0.25 * n) * (0.9 + 0.2 * n2);
float3 c = lerp(base, float3(0.62, 0.62, 0.6), M.x);
c = lerp(c, float3(0.55, 0.42, 0.06), M.y);
return c;
""", [("WP", wp, ""), ("M", m, "")])
    rough = g.custom("return lerp(0.88, 0.6, saturate(M.x + M.y));", [("M", m, "")], unreal.CustomMaterialOutputType.CMOT_FLOAT1)
    g.out(colour, MP.MP_BASE_COLOR)
    g.out(rough, MP.MP_ROUGHNESS)
    finish(mat)


def sidewalk():
    """Trottoir en dalles : UV0 = (m en travers, m le long)."""
    mat = new_material("M_SG_Sidewalk")
    g = Graph(mat)
    uv0, wp = g.uv(0), g.world_pos()
    colour = g.custom("""
float2 t = UV / 0.5;
float grout = max(step(frac(t.x), 0.05), step(frac(t.y + 0.5 * step(0.5, frac(floor(t.x) * 0.5))), 0.05));
float n = frac(sin(dot(floor(t) + floor(WP.xy / 5000.0), float2(12.9898, 78.233))) * 43758.5453);
float3 slab = float3(0.40, 0.38, 0.34) * (0.88 + 0.2 * n);
return lerp(slab, float3(0.2, 0.19, 0.17), grout);
""", [("UV", uv0, ""), ("WP", wp, "")])
    g.out(colour, MP.MP_BASE_COLOR)
    g.out(g.const(0.8), MP.MP_ROUGHNESS)
    finish(mat)


def plain(name, rgb, roughness, metallic=0.0, specular=None, two_sided=False, vertex_colour=False, instance_tint=False):
    mat = new_material(name)
    g = Graph(mat)
    base = g.const3(*rgb)
    if vertex_colour or instance_tint:
        inputs = [("Base", base, "")]
        code = "float3 c = Base;\n"
        if vertex_colour:
            inputs.append(("VC", g.node(unreal.MaterialExpressionVertexColor), ""))
            code += "c *= VC.rgb;\n"
        if instance_tint:
            inputs.append(("Var", g.instance(0, 0.5), ""))
            code += "c *= lerp(float3(0.8, 0.9, 0.75), float3(1.15, 1.05, 0.9), Var);\n"
        base = g.custom(code + "return c;", inputs)
    g.out(base, MP.MP_BASE_COLOR)
    g.out(g.const(roughness), MP.MP_ROUGHNESS)
    if metallic:
        g.out(g.const(metallic), MP.MP_METALLIC)
    if specular is not None:
        g.out(g.const(specular), MP.MP_SPECULAR)
    if two_sided:
        mat.set_editor_property("two_sided", True)
    finish(mat)


def paint():
    """Peinture de carrosserie : couleur par instance (3 flottants), vernis brillant."""
    mat = new_material("M_SG_Paint")
    g = Graph(mat)
    colour = g.custom("return float3(R, G, B);", [("R", g.instance(0, 0.6), ""), ("G", g.instance(1, 0.6), ""), ("B", g.instance(2, 0.6), "")])
    g.out(colour, MP.MP_BASE_COLOR)
    g.out(g.const(0.28), MP.MP_ROUGHNESS)
    g.out(g.const(0.3), MP.MP_METALLIC)
    finish(mat)


def water():
    """Eau : opaque, très lisse (reflets Lumen/RT), houle procédurale en normale monde."""
    mat = new_material("M_SG_Water")
    g = Graph(mat)
    mat.set_editor_property("tangent_space_normal", False)
    wp, t = g.world_pos(), g.node(unreal.MaterialExpressionTime)
    normal = g.custom("""
float2 p = WP.xy / 100.0;
float2 d = 0;
d += 0.045 * cos(dot(p, float2(0.31, 0.17)) + T * 0.9) * float2(0.31, 0.17);
d += 0.035 * cos(dot(p, float2(-0.23, 0.41)) + T * 1.3) * float2(-0.23, 0.41);
d += 0.02 * cos(dot(p, float2(0.9, -0.6)) + T * 2.1) * float2(0.9, -0.6);
d += 0.012 * cos(dot(p, float2(-1.7, -1.1)) + T * 3.0) * float2(-1.7, -1.1);
return normalize(float3(-d.x, -d.y, 1.0));
""", [("WP", wp, ""), ("T", t, "")])
    g.out(g.const3(0.008, 0.026, 0.03), MP.MP_BASE_COLOR)
    g.out(g.const(0.035), MP.MP_ROUGHNESS)
    g.out(g.const(0.5), MP.MP_SPECULAR)
    g.out(normal, MP.MP_NORMAL)
    finish(mat)


def glow():
    """Émissif paramétré (lampes, phares, vitres éclairées) : verre sombre le jour."""
    mat = new_material("M_SG_Glow")
    g = Graph(mat)
    colour = g.node(unreal.MaterialExpressionVectorParameter, parameter_name="Color",
                    default_value=unreal.LinearColor(1.0, 0.9, 0.7, 1.0))
    amount = g.node(unreal.MaterialExpressionScalarParameter, parameter_name="Glow", default_value=0.0)
    emissive = g.custom("return C.rgb * G;", [("C", colour, ""), ("G", amount, "")])
    g.out(g.const3(0.02, 0.022, 0.025), MP.MP_BASE_COLOR)
    g.out(g.const(0.12), MP.MP_ROUGHNESS)
    g.out(emissive, MP.MP_EMISSIVE_COLOR)
    finish(mat)


def shopfront():
    """Devantures (jalon 4b) : vitrine (Sign 0) ou enseigne peinte (Sign 1), couleur et
    éclairage par instance (R, G, B, Glow, Sign), allumage global par le paramètre Night."""
    mat = new_material("M_SG_Shopfront")
    g = Graph(mat)
    night = g.node(unreal.MaterialExpressionScalarParameter, parameter_name="Night", default_value=0.0)
    inputs = [("R", g.instance(0, 1.0), ""), ("G", g.instance(1, 0.8), ""), ("B", g.instance(2, 0.6), ""),
              ("Glow", g.instance(3, 1.0), ""), ("Sign", g.instance(4, 0.0), "")]
    base = g.custom("return lerp(float3(0.02, 0.022, 0.025), float3(R, G, B) * 0.65, Sign);", inputs)
    emissive = g.custom("return float3(R, G, B) * Glow * N;", inputs + [("N", night, "")])
    rough = g.custom("return lerp(0.08, 0.55, Sign);", [inputs[4]], out=unreal.CustomMaterialOutputType.CMOT_FLOAT1)
    g.out(base, MP.MP_BASE_COLOR)
    g.out(emissive, MP.MP_EMISSIVE_COLOR)
    g.out(rough, MP.MP_ROUGHNESS)
    finish(mat)


def facade():
    """Façade des bâtiments générés (prototype Chinatown, docs/BUGS.md) : enduit à la couleur du
    sommet, fenêtres procédurales par étage en UV métriques (UV0 = (abscisse le long du mur,
    hauteur)), allumées la nuit au hasard (UV1.x = graine du bâtiment, paramètre Night).
    Fenêtres filtrées par leur empreinte à l'écran (fwidth) : pas de scintillement au loin."""
    mat = new_material("M_SG_Facade")
    g = Graph(mat)
    night = g.node(unreal.MaterialExpressionScalarParameter, parameter_name="Night", default_value=0.0)
    vc = g.node(unreal.MaterialExpressionVertexColor)
    inputs = [("UV", g.uv(0), ""), ("Seed", g.uv(1), ""), ("VC", vc, ""), ("N", night, "")]
    code = """
float2 p = float2(UV.x / 2.6, UV.y / 3.4);
float2 fw = max(fwidth(p), 1e-4);
float2 c = frac(p);
// Créneau filtré : ouverture de 0.30 à 0.72 en largeur, 0.28 à 0.80 en hauteur.
float2 a = saturate((c - float2(0.30, 0.28)) / fw + 0.5);
float2 b = saturate((float2(0.72, 0.80) - c) / fw + 0.5);
float win = a.x * b.x * a.y * b.y;
win *= saturate(p.y - 1.0);                         // pas de fenêtre au rez-de-chaussée (devantures)
float far = saturate(max(fw.x, fw.y) * 1.5 - 0.25); // au loin : valeur moyenne, pas de motif
win = lerp(win, 0.42 * 0.52 * saturate(p.y - 1.0), far);
float h = frac(sin(dot(float3(floor(p.x), floor(p.y), Seed.x * 97.0), float3(12.9898, 78.233, 37.719))) * 43758.5453);
float lit = lerp(step(0.5, h) * (0.6 + h), 0.45, far);
float3 base = lerp(VC.rgb, float3(0.045, 0.05, 0.055), win * 0.85);
float3 emis = win * lit * N * float3(1.0, 0.78, 0.52);
"""
    base = g.custom(code + "return base;", inputs)
    emissive = g.custom(code + "return emis;", inputs)
    g.out(base, MP.MP_BASE_COLOR)
    g.out(emissive, MP.MP_EMISSIVE_COLOR)
    g.out(g.const(0.8), MP.MP_ROUGHNESS)
    finish(mat)


def roof_tiles():
    """Tuiles canal en terre cuite : UV0 en mètres (u le long du faîtage, v dans la pente).
    Canaux tous les 0,22 m, rangs tous les 0,32 m ; au loin (fwidth), teinte moyenne."""
    mat = new_material("M_SG_RoofTiles")
    g = Graph(mat)
    vc = g.node(unreal.MaterialExpressionVertexColor)
    inputs = [("UV", g.uv(0), ""), ("VC", vc, "")]
    code = """
float2 p = float2(UV.x / 0.22, UV.y / 0.32);
float2 fw = max(fwidth(p), 1e-4);
float ch = 0.5 + 0.5 * cos(6.2832 * p.x);                 // profil arrondi du canal
float row = saturate((frac(p.y) - 0.86) / fw.y + 0.5);    // ombre au recouvrement du rang
float shade = lerp(0.72, 1.06, ch) * (1.0 - 0.35 * row);
float far = saturate(max(fw.x, fw.y) * 2.0 - 0.5);
shade = lerp(shade, 0.86, far);
float n = frac(sin(dot(floor(p), float2(12.9898, 78.233))) * 43758.5453);
float3 clay = float3(0.36, 0.12, 0.06) * VC.rgb * shade * lerp(0.9, 1.1, lerp(n, 0.5, far));
"""
    g.out(g.custom(code + "return clay;", inputs), MP.MP_BASE_COLOR)
    g.out(g.custom(code + "return lerp(0.55, 0.8, 1.0 - ch);", inputs), MP.MP_ROUGHNESS)
    finish(mat)


def build_all():
    asphalt()
    sidewalk()
    plain("M_SG_Curb", (0.33, 0.32, 0.3), 0.8)
    plain("M_SG_Grass", (0.045, 0.06, 0.03), 0.95)  # sol de fosse d'arbre : herbe rase et terre
    plain("M_SG_Leaves", (0.17, 0.3, 0.085), 0.7, specular=0.35, two_sided=True, vertex_colour=True, instance_tint=True)
    plain("M_SG_Bark", (0.075, 0.06, 0.045), 0.9)
    plain("M_SG_Metal", (0.32, 0.33, 0.34), 0.45, metallic=0.7)
    plain("M_SG_Glass", (0.015, 0.02, 0.025), 0.06, specular=0.8)
    plain("M_SG_Tire", (0.02, 0.02, 0.02), 0.9)
    paint()
    water()
    glow()
    shopfront()
    plain("M_SG_Plaster", (0.55, 0.52, 0.46), 0.85)
    facade()
    roof_tiles()
    plain("M_SG_RoofFlat", (0.33, 0.32, 0.3), 0.9, vertex_colour=True)
    log("matériaux de rue construits dans " + DIR)
