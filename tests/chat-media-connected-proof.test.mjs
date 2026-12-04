import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMediaProofArguments,MEDIA_PROOF_SCOPE,syntheticPhotoChallenge,photoMetadataFlags} from '../scripts/chat-media-connected-proof.mjs';

const args=['--run','--ack-test-writes',MEDIA_PROOF_SCOPE.project,'--test-project',MEDIA_PROOF_SCOPE.project,'--origin',MEDIA_PROOF_SCOPE.origin,'--env-file',MEDIA_PROOF_SCOPE.privateDirectory+'/preview.env','--credentials-file',MEDIA_PROOF_SCOPE.privateDirectory+'/test-users.json','--evidence-file','/tmp/sanitized-media-proof.json'];
test('connected proof refuses production, unapproved private files and writes without explicit TEST acknowledgement',()=>{
 assert.equal(parseMediaProofArguments(args).run,true);
 for(const[from,to]of[[MEDIA_PROOF_SCOPE.origin,'https://krakenpfm.ch'],[MEDIA_PROOF_SCOPE.privateDirectory+'/preview.env','/tmp/preview.env'],['--ack-test-writes','--unknown']])assert.throws(()=>parseMediaProofArguments(args.map(value=>value===from?to:value)));
 assert.throws(()=>parseMediaProofArguments(args.filter((_,index)=>![1,2].includes(index))));
});
test('synthetic proof challenge really contains EXIF, numeric GPS coordinates and XMP',async()=>{
 const challenge=await syntheticPhotoChallenge();assert.deepEqual(photoMetadataFlags(challenge.data),{exif:true,gps:true,xmp:true});assert.equal(challenge.width,600);assert.equal(challenge.height,400);assert.ok(challenge.data.length<3670016);
});
