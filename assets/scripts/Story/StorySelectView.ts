/** 书（篇）→章→节，明确禁止尚未解锁的内容；UI 不自行推断最新关卡。 */
import {Node} from 'cc';
import {StoryCatalog,StorySection} from './StoryModel';
import {button,label,panel,ST_BG,ST_DIM,ST_GOLD,ST_INK} from './StoryViewUtils';
export class StorySelectView {
 private root:Node;
 private book=0;
 private chapter=0;
 private page=0;
 private status='';
 private busy=false;
 constructor(parent:Node,private catalog:StoryCatalog,
   private choose:(s:StorySection)=>Promise<void>,private back:()=>void,private experience?:string){
  this.root=panel(parent,'StorySelectRoot',0,0,1560,720,ST_BG);this.draw();
 }
 destroy():void{this.root.destroy();}
 setError(reason:string):void{this.busy=false;this.status=reason;this.draw();}
 private draw():void{
  this.root.destroyAllChildren();
  label(this.root,'Heading','剧情 · 主线 / 支线' ,0,308,970,55,34,ST_GOLD);
  button(this.root,'BackFortress','返回要塞',-643,314,176,50,this.back);
  const books=this.catalog.books;
  panel(this.root,'BooksBg',-544,-40,294,580);panel(this.root,'ChaptersBg',-167,-40,390,580);
  panel(this.root,'SectionsBg',410,-40,730,580);
  label(this.root,'BookTitle','篇',-544,236,250,46,25,ST_GOLD);
  label(this.root,'ChapterTitle','章',-167,236,340,46,25,ST_GOLD);
  label(this.root,'SectionTitle','节（完成 / 最新开放）',410,236,690,46,25,ST_GOLD);
  books.forEach((b,i)=>{
    const isLine=b.id.startsWith('line:');
    const total=b.chapters.reduce((n,c)=>n+c.sections.length,0),cleared=b.chapters.reduce((n,c)=>n+c.sections.filter(s=>s.status==='cleared').length,0);
    const caption=isLine?(i===this.book?'◆ ':'◇ ')+`${b.title}${total?` ${cleared}/${total}`:''}`:(i===this.book?'◆ ':'')+`第${i+1}篇 ${b.title}`;
    button(this.root,'Book_'+b.id,caption,
       -544,175-i*77,254,57,()=>{this.book=i;this.chapter=0;this.page=0;this.draw();},b.chapters.length>0);
  });
  const current=books[this.book];
  const chapters=current?.chapters??[];
  chapters.forEach((c,i)=>{
    const enabled=c.sections.some(s=>s.status!=='locked');
    button(this.root,'Chapter_'+c.id,(i===this.chapter?'◆ ':'')+`第${c.index}章 ${c.title}`,
       -167,184-i*58,345,48,()=>{this.chapter=i;this.page=0;this.draw();},enabled);
  });
  const c=chapters[this.chapter];if(c){
    const sections=c.sections;const items=sections.slice(this.page*6,this.page*6+6);
    items.forEach((s,i)=>{
      const status=s.status==='cleared'?'✓ 已完成':s.contentReady===false?'🔒 内容制作中':s.status==='current'?'★ 最新开放':'🔒 未开放';
      // 纯剧情节点（completionKind==='dialogue'）没有战斗，不显示「战斗待开发」（避免误导）。
      const hasBattle=s.completionKind!=='dialogue';
      const suffix=s.status!=='locked'?(!s.battleReady&&hasBattle?'（战斗待开发）':''):(s.contentReady===false?'':(s.lockedReason?`（${s.lockedReason}）`:''));
      const caption=`${s.id}  ${s.title}     ${status}${suffix}`;
      button(this.root,'Section_'+s.id,caption,410,184-i*69,670,55,()=>{
        if(this.busy)return;this.busy=true;this.status='正在验证关卡权限…';this.draw();
        void this.choose(s).catch(e=>this.setError('关卡权限验证失败：'+String(e)));
      },s.status!=='locked'&&!this.busy);
    });
    if(this.page>0)button(this.root,'Prev','上一页',195,-280,150,47,()=>{this.page--;this.draw();});
    if((this.page+1)*6<sections.length)button(this.root,'Next','下一页',622,-280,150,47,()=>{this.page++;this.draw();});
  }
  // D4=A：支线线未开启时仍显示，但锁定并给出开启条件文案（describeConditions 生成）。
  if(current?.lockedReason)label(this.root,'LineLock','未开启 · 条件：'+current.lockedReason,410,-232,690,36,18,ST_DIM);
  const hasLines=books.some(b=>b.id.startsWith('line:'));
  label(this.root,'StoryNotice',this.status || (this.experience?this.experience+'　·　':'')+'已完成剧情可重玩；未完成关卡按账号条件开放。'+(hasLines?'　·　支线为可选内容，随时可回主线。':''),
   0,-326,1240,43,18,this.status?ST_INK:ST_DIM);
 }
}
