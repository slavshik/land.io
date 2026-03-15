uniform vec3 uColor;
uniform sampler2D uTrailData;
uniform sampler2D uGrooveNormal;
uniform float uTrailCount;
uniform float uCutWidth;
uniform float uMaxSegments;

varying vec3 vWorldPos;
varying vec3 vNormal;

// Returns distance and direction FROM nearest point ON segment TO p
vec3 distToSegmentWithDir(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    vec2 ap = p - a;
    float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 closest = a + t * ab;
    vec2 diff = p - closest;
    float d = length(diff);
    return vec3(d, diff / max(d, 0.0001));
}

void main() {
    vec2 pos = vWorldPos.xz;
    float texelSize = 1.0 / uMaxSegments;

    // Find minimum distance and direction to nearest trail segment
    float minDist = 99999.0;
    vec2 nearestDir = vec2(0.0, 1.0);
    if (uTrailCount >= 2.0) {
        // Step by 1: consecutive points form segments, degenerate gaps between trails
        for (float i = 0.0; i < uMaxSegments - 1.0; i += 1.0) {
            if (i + 1.0 >= uTrailCount) break;
            vec2 a = texture2D(uTrailData, vec2((i + 0.5) * texelSize, 0.5)).xy;
            vec2 b = texture2D(uTrailData, vec2((i + 1.5) * texelSize, 0.5)).xy;

            // Skip degenerate segments (gap between trails or zero-length)
            if (length(a - b) < 0.001) continue;
            if (length(a) < 0.001 || length(b) < 0.001) continue;

            // Cheap AABB reject
            vec2 segMin = min(a, b) - uCutWidth;
            vec2 segMax = max(a, b) + uCutWidth;
            if (pos.x < segMin.x || pos.x > segMax.x || pos.y < segMin.y || pos.y > segMax.y) continue;

            vec3 result = distToSegmentWithDir(pos, a, b);
            if (result.x < minDist) {
                minDist = result.x;
                nearestDir = result.yz;
            }
        }
    }

    // Lighting
    vec3 skyColor = vec3(1.0, 1.0, 1.0) * 1.2;
    vec3 groundColor = vec3(0.267, 0.267, 0.4) * 1.2;
    float hemiMix = dot(vNormal, vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5;
    vec3 hemi = mix(groundColor, skyColor, hemiMix);

    vec3 dirLightDir = normalize(vec3(10.0, 20.0, 10.0));
    float dirDiff = max(dot(vNormal, dirLightDir), 0.0) * 0.6;
    vec3 lighting = hemi + vec3(dirDiff);

    if (minDist < uCutWidth) {
        float t = clamp(minDist / uCutWidth, 0.0, 1.0);

        // Groove normal from texture asset
        vec3 texNormal = texture2D(uGrooveNormal, vec2(t, 0.5)).rgb;
        texNormal = texNormal * 2.0 - 1.0;

        vec3 grooveNormal = normalize(vec3(
            nearestDir.x * texNormal.x,
            texNormal.y,
            nearestDir.y * texNormal.x
        ));

        float gHemiMix = dot(grooveNormal, vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5;
        vec3 gHemi = mix(groundColor, skyColor, gHemiMix);
        float gDirDiff = max(dot(grooveNormal, dirLightDir), 0.0) * 0.6;
        vec3 gLighting = gHemi + vec3(gDirDiff);

        float depthDarken = mix(0.35, 1.0, t);
        gl_FragColor = vec4(uColor * gLighting * depthDarken, 1.0);
    } else {
        gl_FragColor = vec4(uColor * lighting, 1.0);
    }
}
