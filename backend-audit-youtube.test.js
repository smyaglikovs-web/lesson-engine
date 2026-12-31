import test from 'node:test';
import assert from 'node:assert/strict';
import {getYouTubeId} from './src/api/ai.js';
// URL parsing only. No real video, audio, transcript or external request.
test('valid YouTube watch, short, embedded, live and share link IDs are recognized; false domains/extra query fragments are not',()=>{
 const id='AbCdEf_123-';
 for(const url of [id,`https://www.youtube.com/watch?v=${id}&t=20`,`https://youtu.be/${id}?si=synthetic`,`https://m.youtube.com/shorts/${id}`,`https://www.youtube.com/embed/${id}`,`https://www.youtube-nocookie.com/embed/${id}`,`https://www.youtube.com/live/${id}`,`youtu.be/${id}`])assert.equal(getYouTubeId(url),id,url);
 for(const url of [`https://notyoutube.com/watch?v=${id}`,`https://youtube.com.invalid/watch?v=${id}`,`https://youtu.be.invalid/${id}`,`https://www.youtube.com/watch?v=${id}%26other=bad`,`https://www.youtube.com/shorts/not-an-id`,`https://www.youtube.com@invalid.test/watch?v=${id}`,`file:///youtube.com/watch?v=${id}`])assert.equal(getYouTubeId(url),null,url);
});
