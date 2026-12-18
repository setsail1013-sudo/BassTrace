import { memo, useId } from 'react';
import { recordDesign, type RecordSong } from './record-room';

const range = (n: number) => Array.from({length:n}, (_,i)=>i);
const head = 'Georgia, "Songti SC", SimSun, serif';
const sans = '"Segoe UI", "Microsoft YaHei", sans-serif';

function Artwork({id, uid}: {id:string; uid:string}) {
  const {theme,seed,base,mid,accent,ink,dusk} = recordDesign(id);
  const drift = seed % 49 - 24;
  const gradient = 'url(#'+uid+')';
  // Each artwork uses the same four-string detail, interpreted as sound, light or type.
  switch (theme) {
    case 0: // Four strings over a printed sound wave
      return <>
        <circle cx={286+drift} cy="215" r="93" fill={accent}/>
        {range(56).map(i=>{
          const y=172+i*3.2, crest=78+drift+i*2.1;
          return <path key={i} d={`M-5 ${y} Q40 ${y+4} ${crest} ${y-48} C${crest+55} ${y-125} ${crest+70} ${y+66} 255 ${y+3} S360 ${y-32} 410 ${y-55}`}
            stroke={i%14===0?ink:i<28?(dusk?'#ffb1cf':'#8ad7c2'):mid} strokeWidth={i%14===0?2.5:1.3} fill="none"/>;
        })}
      </>;
    case 1: // A moonlit bay, built out of multiple layers of jagged ridges
      return <>
        <defs><linearGradient id={uid} x2="0" y2="1">
          <stop stopColor={base}/><stop offset=".49" stopColor={mid}/><stop offset=".68" stopColor="#e8b9a1"/><stop offset="1" stopColor="#244f75"/>
        </linearGradient></defs>
        <rect width="400" height="400" fill={gradient}/>
        {range(58).map(i=><circle key={i} cx={(i*131+seed)%400} cy={(i*i*23+seed)%187} r={i%3*.32+.45} fill="#fff6cf" opacity=".6"/>)}
        <circle cx={265+drift} cy="177" r="47" fill={ink}/>
        {['#8395b0','#4c6c94','#223f68','#122e50'].map((fill,k)=>{
          const points=range(102).map(i=>{
            const x=i*4;
            const y=210+k*16+(k===3?34:20)*Math.sin(i*.078+k*1.6)+12*Math.sin(i*.17+k+drift*.09)+2*Math.sin(i*5+seed);
            return x+','+Math.min(269,y);
          });
          return <polygon key={fill} points={'0,270 '+points.join(' ')+' 404,270'} fill={fill}/>;
        })}
        <rect y="269" width="400" height="131" fill="#153450"/>
        {range(61).map(i=><path key={i} d={`M${(i*71)%380} ${271+i*2}h${12+(i*7)%124} M${253+drift+12*Math.sin(i*7)} ${271+i*1.7}h${4+(i*17)%29}`}
          stroke={i%4===0?ink:'#8da4bd'} opacity={.78-i*.011} strokeWidth={i%4===0?1.2:2}/>)}
      </>;
    case 2: // Funk sunset and a tiny silhouetted road through the hills
      return <>
        <defs><linearGradient id={uid} x2=".22" y2="1"><stop stopColor="#961b1b"/><stop offset=".6" stopColor={mid}/><stop offset="1" stopColor="#ffc75a"/></linearGradient></defs>
        <rect width="400" height="400" fill={gradient}/>
        <circle cx={182+drift} cy="226" r="111" fill="#ffdb84"/>
        {range(12).map(i=><path key={i} d={`M0 ${192+i*9}h400`} stroke={mid} strokeWidth={.6+i*.56}/>)}
        <path d="M0 190 Q64 171 139 256 Q288 220 400 144V400H0Z" fill="#cb3f1b"/>
        <path d="M0 232 C83 210 169 302 271 253 S330 247 400 207V400H0Z" fill="#86251a"/>
        <path d="M0 265 Q118 287 174 284T400 245V400H0Z" fill={accent}/>
        {range(4).map(i=><path key={i} d={`M200 284 C${258+i*3} 300 ${24-i*14} 318 ${233-i*33} 408`} stroke={i%2?mid:ink} strokeWidth={5+i} fill="none"/>)}
      </>;
    case 3: // Cut-paper double bass
      return <>
        <circle cx={124+drift} cy="230" r="96" fill={accent}/>
        <g transform={`rotate(${14+drift*.22} 209 237)`}>
          <path d="M193 192Q181 180 157 180C113 190 126 225 145 246Q162 273 108 306C46 354 76 410 101 443L328 432C382 331 290 296 272 270Q259 255 276 228C306 176 249 146 222 190Z" fill={mid}/>
          <path d="M187 280L199 22L217 22L232 280Z" fill={mid}/>
          <path d="M190 3 Q242 -1 216 52H197Z" fill={mid}/>
          {[175,188,201,214].map((x,i)=><path key={x} d={`M${x+18} 320L${202+i*4.4} 34`} stroke={base} strokeWidth="2"/>)}
          <path d="M184 321h60M142 357q18 5 25-20t19-15M283 335q-19-1-20-26t-16-19" stroke={base} strokeWidth="5" fill="none"/>
        </g>
        <path d="M319 93l46-20v168l-46 18z" fill={accent}/>
      </>;
    case 4: // Dusk, a skyline and neon reflected in water
      return <>
        <defs><linearGradient id={uid} x2=".1" y2="1"><stop stopColor="#141632"/><stop offset=".4" stopColor={mid}/><stop offset=".63" stopColor={accent}/><stop offset=".91" stopColor="#321c48"/></linearGradient></defs>
        <rect width="400" height="400" fill={gradient}/>
        <circle cx={145+drift} cy="222" r="78" fill="#ffc79f"/>
        {range(30).map(i=>{
          const h=15+((i*21+seed)%65)+(i>14&&i<20?50:0);
          return <g key={i} transform={'translate('+i*14+' '+(265-h)+')'}>
            <rect width="15" height={h} fill={i%3===0?'#492457':base}/>
            <rect x="3" width="1.6" height={h+7} fill={i%2?accent:'#94d6ea'} opacity=".7"/>
            <path d={'M9 6v'+(h-9)} strokeDasharray="2 4" strokeWidth="3" stroke={ink} opacity={i%3?.7:.2}/>
            <path d={'M3 '+(h+3)+'v'+h*.82} strokeWidth="5" stroke={i%2?accent:'#95b8ff'} opacity=".42" strokeDasharray="5 2 1 4"/>
          </g>;
        })}
        {range(4).map(i=><path key={i} d={`M0 ${160+i*8}Q290 ${245+i*8} 400 ${92+i*12}`} stroke={base} fill="none" strokeWidth="1.5"/>)}
      </>;
    default: // A vintage, screen-printed 45
      return <>
        <path d="M0 330L400 62V400H0Z" fill={mid}/>
        <g transform={`translate(${286+drift} 289)`}>
          <circle r="171" fill={accent}/>
          {range(25).map(i=><circle key={i} r={62+i*4.1} fill="none" stroke={i%7===0?ink:'#67524b'} strokeWidth={i%7===0?1.7:1}/>)}
          <circle r="56" fill={ink}/><circle r="11" fill={base}/>
        </g>
        {range(4).map(i=><path key={i} d={'M0 '+(186+i*12)+'l216 214'} stroke={i%2?base:ink} strokeWidth="6"/>)}
      </>;
  }
}

function fitted(text:string, width:number, maxSize:number){
  const chars=Array.from(text.trim());
  const label=chars.length>22?chars.slice(0,21).join('')+'…':text.trim();
  const units=Array.from(label).reduce((sum,c)=>sum+(/^[\x00-\x7F]$/.test(c)?.64:1.04),0);
  return {label, size:Math.min(maxSize,width/Math.max(1,units))};
}

export const RecordSleeve = memo(function RecordSleeve({id,title,artist}:RecordSong) {
  const uid=useId();
  const {base,ink,theme,serial} = recordDesign(id);
  const centered=theme===1||theme===4;
  const width=theme===3?149:352;
  const song=fitted(title,width,theme===5?63:48);
  const singer=fitted(artist,width,16);
  const color=theme===3?ink:'#fff0cf';
  return <svg className="record-art" viewBox="0 0 400 400" aria-hidden="true">
    <rect width="400" height="400" fill={base}/>
    <Artwork id={id} uid={uid}/>
    <g fill={ink} textAnchor={centered?'middle':'start'} transform={'translate('+(centered?200:23)+' 0)'}>
      <text fontFamily={theme===1||theme===3?head:sans} fontWeight={theme===1?500:750} fontSize={song.size} y={35+song.size*.72}>{song.label}</text>
      <text y={58+song.size*.72} fontFamily={sans} fontSize={singer.size} letterSpacing="1.1">{singer.label}</text>
    </g>
    <g fill={color} fontFamily="monospace" fontSize="10" fontWeight="600" letterSpacing="1.1">
      {theme===3&&<rect x="13" y="360" width="107" height="26" rx="2" fill={base}/>}
      <g stroke={color} strokeWidth="2.6" strokeLinecap="round" transform="translate(22 379)">
        <path d="M0 0v-10M5 0v-6M10 0v-12M15 0v-8"/>
      </g>
      <text x="46" y="378">BASSTRACE</text>
      <text x="378" y="378" textAnchor="end">{serial}</text>
    </g>
  </svg>;
});
