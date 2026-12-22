import * as THREE from 'three';

// The rendering look every page shares: neutral tone mapping, soft-edged shadows, ambient
// occlusion, fine surface texture and a glow around hot or lit parts. It works inside the
// existing forward render (no full-screen colour buffer), so the canvas stays transparent and
// the browser's own antialiasing still applies.

const chunk = THREE.ShaderChunk;

// ---------- Tone mapping ----------
// Khronos PBR Neutral: whites stay white and a colour keeps its hue, which is what product
// photography wants. ACES greys whites and shifts orange toward yellow.
chunk.tonemapping_pars_fragment = chunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */`
vec3 CustomToneMapping( vec3 color ) {
  const float start = 0.72; const float desat = 0.12;
  color *= toneMappingExposure;
  color = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 0.88 );
  float x = min( color.r, min( color.g, color.b ) );
  color -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < start ) return color;
  float d = 1.0 - start;
  float top = 1.0 - d * d / ( peak + d - start );
  // Half the roll-off is per channel, as film does it: bright copper turns gold, not pink.
  vec3 each = mix( color, 1.0 - d * d / ( max( color, vec3( start ) ) + d - start ), step( start, color ) );
  color *= top / peak;
  return mix( mix( color, vec3( top ), 1.0 - 1.0 / ( desat * ( peak - top ) + 1.0 ) ), each, 0.6 );
}`);

// ---------- Soft shadows ----------
// Shadows that are tight where parts touch and soften with distance, like a soft box throws.
// Eight lookups find how far away the thing in the way is, and that sets the width of the edge.
// light.shadow.radius carries how fast it widens (addStudioLights sets it).
// at.z is the depth to test; returns 1 in the light and 0 in the shade.
const coarse = () => globalThis.matchMedia?.('(pointer: coarse)').matches;
const softShadow = taps => /* glsl */`
float hswSoftShadow( sampler2D map, vec3 at, float spread, float texel ) {
  float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
  float near = 0.0, hits = 0.0, find = clamp( spread * 0.12, texel * 2.0, 0.02 );
  for ( int i = 0; i < 8; i ++ ) {
    float fi = float( i ), a = fi * 2.399963 + turn;
    float d = unpackRGBAToDepth( texture2D( map, at.xy + vec2( cos( a ), sin( a ) ) * sqrt( ( fi + 0.5 ) / 8.0 ) * find ) );
    if ( d < at.z - 0.0008 ) { near += d; hits += 1.0; }
  }
  if ( hits < 0.5 ) return 1.0;
  if ( hits > 7.5 ) return 0.0; // deep in the shade: no edge near enough to soften
  float w = clamp( ( at.z - near / hits ) * spread, texel * 1.4, 0.02 ), lit = 0.0;
  for ( int i = 0; i < ${taps}; i ++ ) {
    float fi = float( i ), a = fi * 2.399963 + turn, r = sqrt( ( fi + 0.5 ) / float( ${taps} ) );
    lit += step( at.z - r * w * 0.06, unpackRGBAToDepth( texture2D( map, at.xy + vec2( cos( a ), sin( a ) ) * r * w ) ) );
  }
  return lit / float( ${taps} );
}`;
{
  const src = chunk.shadowmap_pars_fragment, from = src.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), to = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', from);
  const fn = src.indexOf('float getShadow(');
  if (from > fn && to > from && fn > 0) {
    chunk.shadowmap_pars_fragment = `${src.slice(0, fn)}${softShadow(coarse() ? 6 : 12)}
${src.slice(fn, from)}#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
    shadow = hswSoftShadow( shadowMap, shadowCoord.xyz, shadowRadius, 1.0 / shadowMapSize.x );
${src.slice(to)}`;
  }
}

// ---------- Uniforms every material shares ----------
// Value noise packed for one texture fetch per lookup: green is red moved by one step in z,
// so linear filtering does the 3D blend. Blue and alpha hold a second, independent noise.
function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4), at = (x, y) => ((y & (size - 1)) * size + (x & (size - 1))) * 4;
  let seed = 7;
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed >>> 24; };
  for (let i = 0; i < data.length; i += 4) { data[i] = next(); data[i + 2] = next(); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const to = at(x, y), from = at(x + 37, y + 239);
    data[to + 1] = data[from]; data[to + 3] = data[from + 2];
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
// Stands in for the screen buffer when there is none: unshaded, and at no surface's depth.
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); white.needsUpdate = true;
export const lookUniforms = {
  ghostTint: { value: new THREE.Color() },
  rimTint: { value: new THREE.Color() },
  glass: { value: 1 },
  screen: { value: white },
  res: { value: new THREE.Vector2(1, 1) }, // canvas pixels
  low: { value: new THREE.Vector4(1, 1, 0, 1) }, // buffer width and height, camera near and far
  grain: { value: 1 },
  noise: { value: noiseTexture() },
};

// ---------- Materials ----------
// 1. Fine texture: metal is brushed (streaks run round a turned part and along a sheet) and
//    plastic has a faint moulded grain. Without it every surface is a perfect gradient.
// 2. Ambient occlusion darkens seams and corners, and dims reflections there too.
// 3. Parts that step back turn to clear glass: edges in blueprint ink, a window highlight on
//    the face, and almost nothing in between, so the part inside stays readable.
// 4. Parts in focus get a copper rim.
const NOISE = /* glsl */`
uniform float uGhost, uRim, uGlass, uGrain, uWood; uniform vec3 uGhostTint, uRimTint; uniform sampler2D uScreen; uniform vec2 uRes; uniform vec4 uLow;
varying vec3 vHswP; varying vec3 vHswN;
uniform sampler2D uNoise;
vec2 hswNoise2( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  vec4 t = texture2D( uNoise, ( i.xy + vec2( 37.0, 239.0 ) * i.z + f.xy + 0.5 ) / 256.0 );
  return mix( t.rb, t.ga, f.z );
}
float hswNoise( vec3 p ) { return hswNoise2( p ).x; }
`;
const GRAIN = /* glsl */`
#include <normal_fragment_maps>
if ( uGhost < 0.5 ) {
  vec3 gp = vHswP * uGrain;
  float flatTop = step( 0.75, abs( normalize( vHswN ).y ) );
  if ( metalnessFactor > 0.45 ) {
    vec3 q = mix( vec3( 1.4, 84.0, 1.4 ), vec3( 1.4, 1.4, 84.0 ), flatTop );
    vec3 s = gp * q; float keep = 1.0 - smoothstep( 0.7, 2.4, max( fwidth( s.y ), fwidth( s.z ) ) );
    float n = keep > 0.0 ? ( dot( hswNoise2( s ), vec2( 0.65, 0.35 ) ) - 0.5 ) * keep : 0.0;
    float broad = hswNoise( gp * 1.6 ) - 0.5;
    roughnessFactor = clamp( roughnessFactor + n * 0.15 + broad * 0.06, 0.06, 1.0 );
    normal = normalize( normal + ( viewMatrix * vec4( mix( vec3( 0, 1, 0 ), vec3( 0, 0, 1 ), flatTop ), 0.0 ) ).xyz * n * 0.06 );
  } else if ( uWood > 0.5 ) {
    // Timber: long wavy growth rings with fine pores, running up the board.
    vec3 wp = uWood > 2.5 ? gp.xzy : uWood > 1.5 ? gp.yxz : gp; // wood: 1 grain along y, 2 along x, 3 along z
    vec3 q = wp * vec3( 2.6, 0.34, 2.6 );
    float ring = q.x * 1.5 + q.z * 1.1 + hswNoise( q * 1.4 ) * 2.4;
    float band = smoothstep( 0.1, 0.75, abs( fract( ring ) - 0.5 ) * 2.0 );
    float pore = hswNoise( wp * vec3( 60.0, 2.4, 60.0 ) );
    float tone = 0.72 + 0.26 * band + ( pore - 0.5 ) * 0.16;
    diffuseColor.rgb *= mix( vec3( 1.0, 0.86, 0.74 ), vec3( 1.0 ), band ) * tone;
    roughnessFactor = clamp( roughnessFactor + ( 0.5 - band ) * 0.14, 0.05, 1.0 );
    normal = normalize( normal + vec3( pore - 0.5, 0.0, 0.5 - pore ) * 0.05 );
  } else {
    vec3 s = gp * 46.0; float keep = 1.0 - smoothstep( 0.2, 0.55, max( fwidth( s.x ), max( fwidth( s.y ), fwidth( s.z ) ) ) );
    keep *= smoothstep( 0.12, 0.45, roughnessFactor );
    if ( keep > 0.0 ) normal = normalize( normal + ( hswNoise2( s ) - 0.5 ).xyx * vec3( 0.05, 0.05, -0.05 ) * keep );
  }
}`;
const OCCLUDE = /* glsl */`
#include <aomap_fragment>
if ( hswAO < 0.99 ) {
  vec3 hswBounce = max( vec3( hswAO ), ( ( hswAO * ( 2.0404 * diffuseColor.rgb - 0.3324 ) + ( 0.6417 - 4.7951 * diffuseColor.rgb ) ) * hswAO + ( 2.7552 * diffuseColor.rgb + 0.6903 ) ) * hswAO );
  float hswNV = saturate( dot( geometry.normal, geometry.viewDir ) );
  float hswSpec = saturate( pow( hswNV + hswAO, exp2( - 16.0 * material.specularRoughness - 1.0 ) ) - 1.0 + hswAO );
  reflectedLight.indirectDiffuse *= hswBounce;
  reflectedLight.directDiffuse *= mix( vec3( 1.0 ), hswBounce, 0.6 );
  reflectedLight.indirectSpecular *= mix( hswSpec, 1.0, 0.35 );
  reflectedLight.directSpecular *= mix( 1.0, hswAO, 0.6 );
}`;
// Glass needs no lighting: a part that has fully stepped back returns here, before the lights,
// shadows and reflections. Cutaway steps stack many glass layers, so this is most of their cost.
const GLASS = /* glsl */`
#include <clearcoat_normal_fragment_maps>
vec3 hswView = normalize( vViewPosition );
float hswFres = 0.0, hswCurve = 0.0;
vec4 hswGlass = vec4( 0.0 );
if ( uGhost + uRim > 0.001 ) {
  hswFres = 1.0 - abs( dot( normal, hswView ) );
  hswCurve = length( fwidth( normalize( vNormal ) ) );
}
if ( uGhost > 0.001 ) {
  // Bends in the surface (bevels, rims, wires) draw as ink lines; flat faces stay clear.
  // A wire only a pixel or two wide is all bend, so it eases off instead of turning solid.
  float bend = smoothstep( 0.05, 0.32, hswCurve ) * ( 1.0 - 0.6 * smoothstep( 0.5, 1.3, hswCurve ) );
  float edge = clamp( pow( hswFres, 4.0 ) * 0.75 + bend * 0.55, 0.0, 1.0 );
  vec3 glint = vec3( 0.0 );
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
    vec3 rv = inverseTransformDirection( reflect( - hswView, normal ), viewMatrix );
    glint = textureCubeUV( envMap, rv, 0.12 ).rgb * ( 0.03 + 0.35 * pow( hswFres, 5.0 ) ) * uGlass;
  #endif
  float a = clamp( 0.018 + edge, 0.0, 1.0 ) * clamp( diffuseColor.a * 3.0, 0.0, 1.0 );
  float all = clamp( a + dot( glint, vec3( 0.3, 0.6, 0.1 ) ) * 0.8, 0.0, 1.0 );
  vec3 tint = mix( uGhostTint, diffuseColor.rgb * 0.6 + totalEmissiveRadiance, 0.08 );
  hswGlass = vec4( ( tint * a + glint ) / max( all, 0.001 ), all );
  if ( uGhost > 0.995 ) {
    gl_FragColor = hswGlass;
    #include <tonemapping_fragment>
    #include <encodings_fragment>
    return;
  }
}
// Occlusion and key shadow for this point, from the buffer drawn at CSS resolution. The four
// nearest texels are weighted by how well their depth matches, so nothing leaks round an edge.
// Where none matches (a fading part, another camera), the point works out its own shadow.
float hswAO = 1.0, hswLit = 1.0; bool hswSeen = false;
{
  vec2 p = gl_FragCoord.xy / uRes * uLow.xy - 0.5, i = floor( p ), f = p - i;
  float best = 1.0, sum = 0.0; vec2 got = vec2( 0.0 );
  for ( int k = 0; k < 4; k ++ ) {
    vec2 o = vec2( mod( float( k ), 2.0 ), k > 1 ? 1.0 : 0.0 );
    vec4 t = texture2D( uScreen, ( i + o + 0.5 ) / uLow.xy );
    float off = abs( mix( uLow.z, uLow.w, t.b * ( 65280.0 / 65535.0 ) + t.a * ( 255.0 / 65535.0 ) ) - vViewPosition.z ) / vViewPosition.z;
    vec2 near = mix( 1.0 - f, f, o );
    float w = ( near.x * near.y + 0.001 ) / ( off + 0.0015 );
    got += t.rg * w; sum += w; best = min( best, off );
  }
  if ( best < 0.02 ) { hswSeen = true; got /= sum; hswAO = got.r; hswLit = got.g; }
}`;
const FINISH = /* glsl */`
  if ( uGhost + uRim > 0.001 ) {
    outgoingLight = mix( outgoingLight, hswGlass.rgb, uGhost );
    diffuseColor.a = mix( diffuseColor.a, hswGlass.a, uGhost );
    outgoingLight += uRimTint * pow( hswFres, 4.0 ) * uRim * 1.4 * ( 0.12 + 0.88 * smoothstep( 0.0008, 0.012, hswCurve ) ); // curved edges, not whole flat faces
  }
  gl_FragColor = vec4( outgoingLight, diffuseColor.a );`;

const LIGHTS = chunk.lights_fragment_begin.replace('all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( directionalShadowMap[ i ]',
  // A face turned away from the light is dark already, so it skips the lookup.
  'directLight.visible && receiveShadow && dot( geometry.normal, directLight.direction ) > 0.0 ? hswSeen ? hswLit : getShadow( directionalShadowMap[ i ]');

const patched = new WeakSet();
export function xray(material) {
  if (!material.isMeshStandardMaterial || patched.has(material)) return material;
  patched.add(material); // userData is copied by clone(), this is not
  const wood = { value: material.userData.wood ?? 0 };
  const ghost = { value: 0 }, rim = { value: 0 };
  material.userData.xray = { ghost, rim };
  const own = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    own?.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      uGhost: ghost, uRim: rim, uGhostTint: lookUniforms.ghostTint, uRimTint: lookUniforms.rimTint,
      uGlass: lookUniforms.glass, uScreen: lookUniforms.screen, uRes: lookUniforms.res, uLow: lookUniforms.low, uGrain: lookUniforms.grain, uNoise: lookUniforms.noise, uWood: wood,
    });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vHswP; varying vec3 vHswN;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHswP = position * vec3( length( modelMatrix[0].xyz ), length( modelMatrix[1].xyz ), length( modelMatrix[2].xyz ) ); vHswN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${NOISE}void main() {`)
      .replace('#include <normal_fragment_maps>', GRAIN)
      .replace('#include <clearcoat_normal_fragment_maps>', GLASS)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <aomap_fragment>', OCCLUDE)
      .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', FINISH);
  };
  material.customProgramCacheKey = () => `hsw-look${own ?? ''}`; // a page's own shader change keeps its own program
  return material;
}

// ---------- Screen passes ----------
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quadGeo = new THREE.PlaneGeometry(2, 2);
const quadVert = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const pass = (uniforms, fragmentShader, extra = {}) => {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: quadVert, fragmentShader, depthTest: false, depthWrite: false, ...extra });
  const mesh = new THREE.Mesh(quadGeo, material); mesh.frustumCulled = false;
  return { uniforms, material, draw(renderer, target) { renderer.setRenderTarget(target); renderer.render(mesh, quadCam); } };
};

const AO = /* glsl */`
  #include <packing>
  ${softShadow(12)}
  uniform sampler2D tShadow; uniform mat4 uShadow; uniform vec4 uCast; uniform vec2 uSpan;
  uniform sampler2D tDepth, tNormal; uniform mat4 uInv; uniform float uRadius, uScale, uAspect; varying vec2 vUv;
  vec3 at( vec2 uv ) { vec4 c = uInv * vec4( uv * 2.0 - 1.0, texture2D( tDepth, uv ).x * 2.0 - 1.0, 1.0 ); return c.xyz / c.w; }
  void main() {
    if ( texture2D( tDepth, vUv ).x >= 1.0 ) { gl_FragColor = vec4( 1.0 ); return; } // empty: unshaded, at the far plane
    vec3 P = at( vUv ), N = normalize( texture2D( tNormal, vUv ).xyz * 2.0 - 1.0 );
    float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
    float reach = uRadius * uScale / - P.z, wide = 0.0, fine = 0.0;
    for ( int i = 0; i < TAPS; i ++ ) {
      float t = ( float( i ) + 0.5 ) / float( TAPS ), a = float( i ) * 2.399963 + turn;
      vec2 uv = vUv + vec2( cos( a ) / uAspect, sin( a ) ) * reach * t * t;
      vec3 v = at( uv ) - P;
      float vv = dot( v, v ), vn = max( dot( v, N ) - uRadius * 0.012, 0.0 ) / sqrt( vv + 1e-9 );
      wide += vn * smoothstep( uRadius * uRadius, 0.0, vv );
      float rr = uRadius * 0.22; fine += vn * smoothstep( rr * rr, 0.0, vv );
    }
    float ao = 1.0 - ( wide * 1.25 + fine * 0.95 ) / float( TAPS );
    // uCast: how fast the edge softens (0: no shadow), one shadow texel, the light's two biases.
    float lit = 1.0;
    if ( uCast.x > 0.0 ) {
      vec3 s = ( uShadow * vec4( P + N * uCast.w, 1.0 ) ).xyz; s.z += uCast.z;
      if ( all( lessThan( abs( s - 0.5 ), vec3( 0.5 ) ) ) ) lit = hswSoftShadow( tShadow, s, uCast.x, uCast.y );
    }
    float z = clamp( ( - P.z - uSpan.x ) / ( uSpan.y - uSpan.x ), 0.0, 1.0 ) * 65535.0, high = floor( z / 256.0 );
    gl_FragColor = vec4( pow( clamp( ao, 0.0, 1.0 ), 1.8 ), lit, high / 255.0, ( z - high * 256.0 ) / 255.0 );
  }`;
const AO_BLUR = /* glsl */`
  uniform sampler2D tMap; uniform vec2 uStep, uSpan; varying vec2 vUv;
  float z( vec4 t ) { return mix( uSpan.x, uSpan.y, t.b * ( 65280.0 / 65535.0 ) + t.a * ( 255.0 / 65535.0 ) ); }
  void main() {
    vec4 mid = texture2D( tMap, vUv ); float c = z( mid ); vec2 sum = mid.rg, w = vec2( 1.0 );
    for ( int i = -3; i <= 3; i ++ ) {
      if ( i == 0 ) continue;
      vec4 t = texture2D( tMap, vUv + uStep * float( i ) );
      vec2 k = exp( - float( i * i ) * vec2( 0.16, 0.4 ) - abs( z( t ) - c ) / ( c * 0.008 ) ); // a shadow keeps a sharper edge
      sum += t.rg * k; w += k;
    }
    gl_FragColor = vec4( sum / w, mid.ba );
  }`;
const GLOW_BLUR = /* glsl */`
  uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
  void main() {
    vec4 sum = vec4( 0.0 ); float w = 0.0;
    for ( int i = -7; i <= 7; i ++ ) { float k = exp( - float( i * i ) * 0.055 ); sum += texture2D( tMap, vUv + uStep * float( i ) ) * k; w += k; }
    gl_FragColor = sum / w;
  }`;
const GLOW_OUT = /* glsl */`
  uniform sampler2D tNear, tWide; uniform float uCover, uAmount; varying vec2 vUv;
  void main() {
    vec3 g = texture2D( tNear, vUv ).rgb * 0.3 + texture2D( tWide, vUv ).rgb * 0.55;
    g = ( 1.0 - exp( - g * 1.6 ) ) * 0.62 * uAmount;
    gl_FragColor = vec4( g, max( g.r, max( g.g, g.b ) ) * uCover );
  }`;

const isGlow = o => {
  if (o.userData.noGlow) return false;
  for (const m of [].concat(o.material)) {
    if (!m || m.opacity < 0.04 || m.userData.xray?.ghost.value > 0.5) continue;
    if (m.emissive) { if (Math.max(m.emissive.r, m.emissive.g, m.emissive.b) * m.emissiveIntensity > 0.3) return true; }
    else if (o.isMesh && m.blending === THREE.AdditiveBlending) return true;
    else if (o.isMesh && m.isMeshBasicMaterial && !m.toneMapped && !m.map && m.opacity > 0.2 && Math.max(m.color.r, m.color.g, m.color.b) > 0.5) return true;
  }
  return false;
};
const GLOW_LAYER = 7;

// Adds the passes to a stage. extent is the size of the view (the page's camera distance), so
// the occlusion radius and the surface texture suit a 15 mm bolt and a 12 m escalator alike.
export function addLook(stage, { extent = 11, glow = true } = {}) {
  const { renderer, scene, camera } = stage;
  lookUniforms.grain.value = 11 / extent;
  // The passes read the depth buffer. A browser that cannot gets the materials without them.
  const able = renderer.capabilities.isWebGL2 || renderer.extensions.has('WEBGL_depth_texture');
  const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const target = (opts = {}) => { const t = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...opts }); t.texture.generateMipmaps = false; return t; };
  const normals = target({ depthTexture: depth }), a = target({ depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), b = a.clone(), tiny = target({ depthBuffer: false });
  const lit = target({ depthTexture: depth }); lit.texture.encoding = THREE.sRGBEncoding;
  const g1 = target({ depthBuffer: false }), g2 = target({ depthBuffer: false }), w1 = target({ depthBuffer: false }), w2 = target({ depthBuffer: false });
  const normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  const aoPass = pass({ tDepth: { value: depth }, tNormal: { value: normals.texture }, uInv: { value: new THREE.Matrix4() }, uRadius: { value: 1 }, uScale: { value: 1 }, uAspect: { value: 1 },
    tShadow: { value: null }, uShadow: { value: new THREE.Matrix4() }, uCast: { value: new THREE.Vector4() }, uSpan: { value: new THREE.Vector2() } }, `#define TAPS ${coarse() ? 8 : 12}\n${AO}`);
  const blur = pass({ tMap: { value: null }, uStep: { value: new THREE.Vector2() }, uSpan: { value: new THREE.Vector2() } }, AO_BLUR);
  const soft = pass({ tMap: { value: null }, uStep: { value: new THREE.Vector2() } }, GLOW_BLUR);
  const out = pass({ tNear: { value: g1.texture }, tWide: { value: w1.texture }, uCover: { value: 0 }, uAmount: { value: 1 } }, GLOW_OUT, {
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
  });
  // Looks at nothing. Drawing the scene with it updates the shadow map and only that.
  const blind = new THREE.PerspectiveCamera(1, 1, 1e-4, 2e-4); blind.position.set(0, 1e7, 0); blind.up.set(0, 0, 1); blind.lookAt(0, 2e7, 0); blind.updateMatrixWorld();
  let w = 0, h = 0, glowing = [], key = null;
  const size = new THREE.Vector2(), keep = new THREE.Color();

  function resize() {
    renderer.getDrawingBufferSize(size);
    lookUniforms.res.value.copy(size);
    const pr = renderer.getPixelRatio(), nw = Math.max(1, Math.round(size.x / pr)), nh = Math.max(1, Math.round(size.y / pr));
    if (nw === w && nh === h) return false;
    w = nw; h = nh;
    [normals, a, b, lit].forEach(t => t.setSize(w, h));
    [g1, g2].forEach(t => t.setSize(Math.ceil(w / 2), Math.ceil(h / 2)));
    [w1, w2].forEach(t => t.setSize(Math.ceil(w / 6), Math.ceil(h / 6)));
    return true;
  }

  const hidden = [];
  // The scene's depth and normals, then how much of its surroundings each point is shut in by.
  function occlude() {
    hidden.forEach(o => { o.visible = false; });
    scene.overrideMaterial = normalMat;
    renderer.setRenderTarget(normals); renderer.setClearColor(0x8080ff, 1); renderer.clear(); renderer.render(scene, camera);
    scene.overrideMaterial = null;
    hidden.forEach(o => { o.visible = true; });

    const u = aoPass.uniforms;
    u.uInv.value.copy(camera.projectionMatrixInverse);
    u.uRadius.value = (stage.cam?.r ?? extent) * 0.075;
    u.uScale.value = camera.projectionMatrix.elements[5] / 2; u.uAspect.value = camera.aspect;
    u.uSpan.value.set(camera.near, camera.far); blur.uniforms.uSpan.value.copy(u.uSpan.value);
    const cast = key?.shadow, map = cast?.map;
    u.uCast.value.x = map ? cast.radius : 0;
    if (map) {
      u.tShadow.value = map.texture; u.uShadow.value.multiplyMatrices(cast.matrix, camera.matrixWorld);
      u.uCast.value.set(cast.radius, 1 / cast.mapSize.x, cast.bias, cast.normalBias);
    }
    aoPass.draw(renderer, a);
    blur.uniforms.tMap.value = a.texture; blur.uniforms.uStep.value.set(1 / w, 0); blur.draw(renderer, b);
    blur.uniforms.tMap.value = b.texture; blur.uniforms.uStep.value.set(0, 1 / h); blur.draw(renderer, a);
  }
  function before() {
    const resized = resize();
    hidden.length = 0; glowing = [];
    scene.traverseVisible(o => {
      if (o.isLight) { o.layers.enable(GLOW_LAYER); if (o.castShadow) key = o; return; }
      if (!o.material) return;
      const m = [].concat(o.material);
      m.forEach(x => { if (x.isMeshStandardMaterial && !patched.has(x)) { xray(x); x.needsUpdate = true; } });
      if (glow && isGlow(o)) glowing.push(o);
      if (!o.isMesh || o.userData.noContactShadow && o.userData.noOcclusion !== false || m[0].blending === THREE.AdditiveBlending || m[0].opacity < 0.9 || m[0].isShaderMaterial || m[0].isShadowMaterial) hidden.push(o);
    });
    const fresh = resized || (stage.plan?.view ?? true); // same view, same scene: last frame's shading holds
    const auto = renderer.shadowMap.autoUpdate, clearAlpha = renderer.getClearAlpha(); renderer.getClearColor(keep);
    renderer.shadowMap.autoUpdate = false;
    const background = scene.background; scene.background = null;
    if (stage.plan?.shadow ?? true) { renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(tiny); renderer.render(scene, blind); }
    if (fresh && able) occlude();
    if (able) lookUniforms.screen.value = a.texture;
    else glowing = [];
    lookUniforms.low.value.set(w, h, camera.near, camera.far);

    // Hot wires, lamps and beams: drawn alone against the scene's depth, then blurred twice.
    if (glowing.length) {
      glowing.forEach(o => o.layers.enable(GLOW_LAYER));
      const mask = camera.layers.mask; camera.layers.set(GLOW_LAYER);
      renderer.setRenderTarget(lit); renderer.setClearColor(0x000000, 0);
      const autoClear = renderer.autoClear; renderer.autoClear = false;
      renderer.clear(true, false, false); renderer.render(scene, camera);
      renderer.autoClear = autoClear; camera.layers.mask = mask;
      glowing.forEach(o => o.layers.disable(GLOW_LAYER));
      const run = (src, t1, t2, spread) => {
        const s = soft.uniforms;
        s.tMap.value = src.texture; s.uStep.value.set(spread / t1.width, 0); soft.draw(renderer, t2);
        s.tMap.value = t2.texture; s.uStep.value.set(0, spread / t1.height); soft.draw(renderer, t1);
      };
      run(lit, g1, g2, 1); run(g1, w1, w2, 1.3);
    }
    renderer.setRenderTarget(null); renderer.setClearColor(keep, clearAlpha);
    scene.background = background; renderer.shadowMap.autoUpdate = auto;
  }
  function after() {
    lookUniforms.screen.value = white; // a page's own renders (a camera feed) must not read this view's shading
    if (!glowing.length) return;
    const autoClear = renderer.autoClear; renderer.autoClear = false;
    out.draw(renderer, null);
    renderer.autoClear = autoClear;
  }
  stage.beforeRender(before);
  return { after, glow: out.uniforms };
}
