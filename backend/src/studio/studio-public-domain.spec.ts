import {studioPublicRootDomain} from './studio-public-domain';

const settings=['STUDIO_PUBLIC_ROOT_DOMAIN','ROOT_DOMAIN','NEXT_PUBLIC_ROOT_DOMAIN','FRONTEND_URL','PUBLIC_APP_URL','NODE_ENV'] as const;
let original:Record<string,string|undefined>={};
beforeEach(()=>{
  original=Object.fromEntries(settings.map(key=>[key,process.env[key]]));
  for(const key of settings)delete process.env[key];
});
afterEach(()=>{
  for(const key of settings){
    if(original[key]===undefined)delete process.env[key];
    else process.env[key]=original[key];
  }
});
describe('Customer website hostname configuration',()=>{
  it('uses the public tenant domain even while Next.js runs on localhost',()=>{
    process.env.STUDIO_PUBLIC_ROOT_DOMAIN='gallerista.app';
    process.env.ROOT_DOMAIN='localhost';
    process.env.NEXT_PUBLIC_ROOT_DOMAIN='http://localhost:3000';
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
  it('accepts a public https origin but returns only its hostname',()=>{
    process.env.STUDIO_PUBLIC_ROOT_DOMAIN='https://gallerista.app/';
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
  it('accepts the older public ROOT_DOMAIN configuration',()=>{
    process.env.ROOT_DOMAIN='https://gallerista.app';
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
  it('returns localhost in development when only local frontend hosts are configured',()=>{
    process.env.NODE_ENV='development';
    process.env.ROOT_DOMAIN='localhost';
    process.env.NEXT_PUBLIC_ROOT_DOMAIN='http://localhost:3000';
    expect(studioPublicRootDomain()).toBe('localhost');
  });
  it('uses the public frontend domain in production when legacy root settings are local',()=>{
    process.env.NODE_ENV='production';
    process.env.ROOT_DOMAIN='localhost';
    process.env.NEXT_PUBLIC_ROOT_DOMAIN='http://localhost:3000';
    process.env.FRONTEND_URL='https://gallerista.app';
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
  it('falls back to the platform primary domain in production when all root settings are missing',()=>{
    process.env.NODE_ENV='production';
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
  it('does not generate localhost tenant URLs when a production runtime omits NODE_ENV',()=>{
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
  it('ignores malformed domains and continues to a valid public root',()=>{
    process.env.STUDIO_PUBLIC_ROOT_DOMAIN='bad..domain';
    process.env.ROOT_DOMAIN='https://gallerista.app/';
    expect(studioPublicRootDomain()).toBe('gallerista.app');
  });
});
