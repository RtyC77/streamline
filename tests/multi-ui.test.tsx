import {afterEach,describe,it,expect,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {ShareOptions} from '../src/components/ShareOptions';
import {SiteBrand} from '../src/components/SiteBrand';
import {matchesRoom, RoomCard} from '../src/components/RoomDirectory';
import {RoomPage} from '../src/pages/RoomPage';
import {validStill} from '../src/media/still';
afterEach(()=>vi.unstubAllGlobals());
describe('Download e atualização do desktop', () => {
  it('coloca o download direto do GitHub ao lado do changelog no navegador', () => {
    const html = renderToStaticMarkup(<SiteBrand />);
    expect(html).toContain('https://github.com/RtyC77/streamline/releases/latest/download/StreamLine-Desktop-Setup.exe');
    expect(html.indexOf('release-trigger')).toBeLessThan(html.indexOf('Baixar para Windows'));
  });

  it('oferece a atualização da instalação atual no desktop', () => {
    vi.stubGlobal('window', { streamlineDesktop: { update: vi.fn() } });
    const html = renderToStaticMarkup(<SiteBrand />);
    expect(html).toContain('Atualizar desktop');
    expect(html).not.toContain('/releases/latest/download/');
  });
});
describe('Catálogo de salas', () => {
  const room = {
    id: 'sala', name: 'Sala de Estudos', access_mode: 'private' as const, max_members: 5,
    participants: [{ nickname: 'João', sharing: true }],
  };

  it('usa os dados da sala para os filtros e para o selo ao vivo', () => {
    expect(matchesRoom(room, 'Estudos', 'joao')).toBe(true);
    expect(matchesRoom(room, 'Privadas', '')).toBe(true);
    expect(matchesRoom(room, 'Jogos', '')).toBe(false);
    expect(matchesRoom({ ...room, participants: [] }, 'Ao vivo', '')).toBe(false);
    const html = renderToStaticMarkup(<RoomCard room={room} busy={false} pending={false} featured onEnter={() => {}} />);
    expect(html).toContain('Ao vivo');
    expect(html).toContain('1 de 5 participantes');
    expect(html).toContain('aria-haspopup="dialog"');
  });
});
describe('Compartilhamento e seleção',()=>{
 it('oferece áudio do sistema desmarcado e avisa sobre outros aplicativos',()=>{
  const html=renderToStaticMarkup(<ShareOptions onClose={()=>{}} onShare={()=>{}}/>);
  expect(html).toContain('Compartilhar áudio do sistema');expect(html).toContain('YouTube');expect(html).not.toContain('checked=""');
  const opted=renderToStaticMarkup(<ShareOptions initial={{resolution:480,fps:24,systemAudio:true}} onClose={()=>{}} onShare={()=>{}}/>);expect(opted).toContain('checked=""');
 });
 it('oferece as novas resoluções e taxas de quadros e avisa sobre configurações pesadas',()=>{
  const html=renderToStaticMarkup(<ShareOptions onClose={()=>{}} onShare={()=>{}}/>);
  for(const value of [480,720,1080,24,30,48,60])expect(html).toContain(`value="${value}"`);
  expect(html).toContain('Escolher janela e compartilhar');
  expect(html).toContain('Testar imagem e áudio');
  expect(html).not.toContain('extremamente pesada');
  for(const initial of [{resolution:1080,fps:30},{resolution:720,fps:48},{resolution:720,fps:60}] as const){
   const heavy=renderToStaticMarkup(<ShareOptions initial={initial} onClose={()=>{}} onShare={()=>{}}/>);
   expect(heavy).toContain('role="alert"');
   expect(heavy).toContain('extremamente pesada');
  }
 });
 it('oferece visualização lado a lado e mostra o limite ao criador',()=>{
  vi.stubGlobal('window',{isSecureContext:false});vi.stubGlobal('location',{origin:'https://example.com'});
  const html=renderToStaticMarkup(<RoomPage self="a" invite="abc" onLeave={()=>{}} initial={{room:{id:'room',name:'Sala',created_by:'a',channel_epoch:'epoch',expires_at:'2099-01-01',broadcaster_id:null,stream_session:null},members:['a','b','c'].map(user_id=>({user_id,client_id:user_id,nickname:`Pessoa ${user_id}`})),streams:['a','b','c'].map(broadcaster_id=>({broadcaster_id,session_id:broadcaster_id}))}}/>);
  expect(html.match(/class="stream-tile/g)).toHaveLength(3);expect(html).not.toContain('<video');expect(html).toContain('Prévia indisponível');
  expect(html).toContain('Ver telas lado a lado');
  expect(html).toContain('Alterar limite (5 pessoas)');
 });
 it('recusa imagem grande ou conteúdo de outro tipo no canal de prévias',()=>{
  expect(validStill('data:image/jpeg;base64,YQ==')).toBe(true);
  expect(validStill('data:image/svg+xml;base64,YQ==')).toBe(false);
  expect(validStill('data:image/jpeg;base64,'+'a'.repeat(60000))).toBe(false);
 });
});
