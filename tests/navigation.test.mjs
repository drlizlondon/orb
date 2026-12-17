import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitGalaxyDistance,advanceProgress} from '../dist/navigation.js';
test('journey gestures are bounded and reversible',()=>{assert.equal(advanceProgress(0,-500),0);assert.equal(advanceProgress(1,500),1);assert.equal(advanceProgress(advanceProgress(.4,360),-360),.4);});
test('the complete galaxy fits phone, tablet, desktop and ultrawide viewports',()=>{
 for(const [w,h] of [[320,568],[390,844],[768,1024],[1366,768],[1920,1080],[3440,1440]])for(const elevation of [.25,.6,.95]){
 const d=fitGalaxyDistance(w,h,elevation),t=Math.tan(Math.PI/8);
 for(let i=0;i<360;i++){const a=i*Math.PI/180,x=Math.cos(a)*10.0,z=Math.sin(a)*10.0,depth=d-z*Math.cos(elevation);
 assert.ok(Math.abs(x/depth/t/(w/h))<(w<600?.75:.88),`horizontal fit ${w}x${h}`);
 assert.ok(Math.abs(z*Math.sin(elevation)/depth/t)<.76,`vertical fit ${w}x${h}`);}
 }
});

import {projects} from '../dist/projects.js';
test('project destinations are the original Galaxy Cloud collection plus the LinkedIn, Instagram, Newsletter, Ideas, Words and Factory tools (the cover series tile is gone; its URL only redirects)',()=>{
 assert.deepEqual(projects.map(p=>p.url),['https://bigpictureplanner.app','https://girlplanner.lovable.app','https://savemysummary.lovable.app/','https://publishingdesk.lovable.app','https://webuildforgood.com/departure-alarm/','https://drlizlondon.github.io/orb/carousel/','https://drlizlondon.github.io/orb/carousel-insta/','https://drlizlondon.github.io/orb/newsletter/','https://drlizlondon.github.io/orb/ideas/','https://drlizlondon.github.io/orb/words/','https://drlizlondon.github.io/orb/factory/']);
 const radii=projects.map(p=>Math.hypot(p.position[0],p.position[2]));
 assert.equal(new Set(radii.map(r=>r.toFixed(1))).size,11);
 assert.ok(radii.every(r=>r>5&&r<8.5));
});

test('camera fit cache recalculates for meaningful tilt and viewport changes', async()=>{
 const {createFitDistanceCache}=await import('../dist/navigation.js');
 let calls=0;const fit=createFitDistanceCache((w,h,e)=>{calls++;return w+h+e;});
 const first=fit(1000,800,.6);
 assert.equal(fit(1000,800,.6004),first);
 assert.equal(calls,1);
 fit(1000,800,.601);fit(900,800,.601);
 assert.equal(calls,3);
});
