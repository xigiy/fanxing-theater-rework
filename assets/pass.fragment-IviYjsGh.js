import{m as r}from"./babylon-stage-BSzmQBOf.js";import"./preload-helper-DtmfoT77.js";import"./shader-DqJ9xN6L.js";import"./output-ghb96HKF.js";const e="passPixelShader",o=`varying vec2 vUV;uniform sampler2D textureSampler;
#define CUSTOM_FRAGMENT_DEFINITIONS
void main(void) 
{gl_FragColor=texture2D(textureSampler,vUV);}`;r.ShadersStore[e]||(r.ShadersStore[e]=o);const s={name:e,shader:o};export{s as passPixelShader};
