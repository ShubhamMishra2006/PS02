import {readFileSync,existsSync,writeFileSync,appendFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {parseEnv} from 'node:util';
import {envFile,loadSettings} from '../backend/config.js';
import {product} from '../product.js';

const fresh=()=>randomBytes(32).toString('hex');
const command=process.argv[2]||'setup';
try {
  if(command==='setup'){
    if(!existsSync(envFile)){
      const example=readFileSync(new URL('../.env.example',import.meta.url),'utf8');
      writeFileSync(envFile,example.replace(/^APP_SECRET=$/m,'APP_SECRET='+fresh()),{flag:'wx',mode:0o600});
      console.log('Created .env with a private APP_SECRET. Keep this file on your machine.');
    }else{
      const saved=parseEnv(readFileSync(envFile,'utf8'));
      if(!saved.APP_SECRET?.trim()){
        appendFileSync(envFile,'\nAPP_SECRET='+fresh()+'\n');
        console.log('Added a private APP_SECRET. Kept other settings.');
      }else console.log('Kept your existing .env and APP_SECRET.');
    }
    console.log('For Gmail testing, enter ADMIN_EMAIL, JUDGE_EMAIL and TEAM_EMAIL in .env. Save the Google Web client as private/google.json.');
    console.log('Run node tools/setup.js check when ready.');
  }else{
    const cfg=loadSettings(command==='production'?'prod':'local');
    if(product.schedule&&!cfg.googleId)throw Error('Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for Calendar and Meet. Email alone can run with both blank.');
    console.log('Settings passed offline validation. Provider access still needs a live test.');
    console.log('Portal address '+cfg.origin);
    if(product.schedule)console.log('Google redirect URI '+cfg.origin+'/api/schedule/callback');
    if(cfg.local)console.log('Stop any running portal and run npm.cmd run connect to authorize the organizer.');
  }
}catch(e){console.error(e.message);process.exitCode=1}
