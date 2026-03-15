uniform vec3 uColor;
uniform sampler2D uTrailData;
uniform float uTrailCount;
uniform float uCutWidth;
uniform float uMaxSegments;

varying vec3 vWorldPos;
varying vec3 vNormal;

float distToSegment(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    vec2 ap = p - a;
    float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 closest = a + t * ab;
    return length(p - closest);
}

void main() {
    vec2 pos = vWorldPos.xz;
    float texelSize = 1.0 / uMaxSegments;

    // Find minimum distance to any trail segment
    float minDist = 99999.0;
    if (uTrailCount >= 2.0) {
        for (float i = 0.0; i < 511.0; i += 2.0) {
            if (i + 1.0 >= uTrailCount) break;
            vec2 a = texture2D(uTrailData, vec2((i + 0.5) * texelSize, 0.5)).xy;
            vec2 b = texture2D(uTrailData, vec2((i + 1.5) * texelSize, 0.5)).xy;
            if (length(a - b) < 0.001) continue;
            float d = distToSegment(pos, a, b);
            minDist = min(minDist, d);
        }
    }

    // Match Three.js HemisphereLight(0xffffff, 0x444466, 1.2) + DirectionalLight(0xffffff, 0.6)
    vec3 skyColor = vec3(1.0, 1.0, 1.0) * 1.2;
    vec3 groundColor = vec3(0.267, 0.267, 0.4) * 1.2;
    float hemiMix = dot(vNormal, vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5;
    vec3 hemi = mix(groundColor, skyColor, hemiMix);

    vec3 dirLightDir = normalize(vec3(10.0, 20.0, 10.0));
    float dirDiff = max(dot(vNormal, dirLightDir), 0.0) * 0.6;

    vec3 lighting = hemi + vec3(dirDiff);

    if (minDist < uCutWidth) {
        // Inner wall — darker shade simulating the cut face
        float depth = 1.0 - minDist / uCutWidth; // 0 at edge, 1 at center
        vec3 wallColor = uColor * mix(0.4, 0.25, depth) * lighting;
        gl_FragColor = vec4(wallColor, 1.0);
    } else {
        gl_FragColor = vec4(uColor * lighting, 1.0);
    }
}
