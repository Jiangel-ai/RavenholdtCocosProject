import { _decorator, Component, Label, Node, resources, Sprite, SpriteFrame, UITransform, Graphics, Color } from 'cc';
import { CocosBattleCutout, CutoutRig, loadCutout } from './CocosBattleCutout';
import { actorArtGeometry } from './GothicBattleArt';
import { REVIEW_ACTORS, REVIEW_CONTRACT_SHA, ReviewActor } from './Dev1215ReviewData';
const {ccclass,property}=_decorator;
const MOTIONS='idle move attack attack_heavy cast hit hit_heavy displaced guard reaction heal status death spawn withdraw interact'.split(' ');
type Frame=SpriteFrame & {addRef?():unknown;decRef?():unknown};
type Result={actor:string;status:'loaded_and_exercised'|'failed';files:number;poses:number;reason:string};
/** Explicitly attach ONLY to a disposable, empty Creator Canvas. No battle registration or authority. */
@ccclass('Dev1215NativeReview')
export class Dev1215NativeReview extends Component {
    @property({tooltip:'0 = all 28; 1..28 = single actor for visual inspection'}) actorNumber=0;
    @property({tooltip:'Seconds per sampled pose; default 0.25; use 1 for manual visual review'}) secondsPerPose=.25;
    @property({tooltip:'Optional death grounding comparison, not an approval'}) previewGrounding=false;
    private stage:Node|null=null; private actorRoot:Node|null=null; private staticNode:Node|null=null; private caption:Label|null=null;
    private renderer:CocosBattleCutout|null=null;private owned:Frame[]=[];private token=0;
    private rows:ReviewActor[]=[];private index=0;private phase:'idle'|'loading'|'playing'|'next'|'done'='idle';
    private elapsed=0;private pose=0;private loaded=0;private results:Result[]=[];
    private makeNode(parent:Node,name:string,x:number,y:number):Node{const n=new Node(name);n.layer=parent.layer;parent.addChild(n);n.setPosition(x,y);return n;}
    private label(parent:Node,name:string,x:number,y:number,w:number,text:string):Label{const n=this.makeNode(parent,name,x,y);n.addComponent(UITransform).setContentSize(w,42);const l=n.addComponent(Label);l.fontSize=20;l.lineHeight=24;l.string=text;return l;}
    private image(parent:Node,name:string,x:number,y:number,w:number,h:number,frame:Frame):Node{const n=this.makeNode(parent,name,x,y),t=n.addComponent(UITransform),s=n.addComponent(Sprite) as Sprite & {trim?:boolean};s.sizeMode=Sprite.SizeMode.CUSTOM;s.trim=false;s.spriteFrame=frame;t.setContentSize(w,h);return n;}
    start():void{
        if(this.phase!=='idle')return;
        if(!Number.isInteger(this.actorNumber)||this.actorNumber<0||this.actorNumber>REVIEW_ACTORS.length||!Number.isFinite(this.secondsPerPose)||this.secondsPerPose<=0){console.error('DEV1215_REVIEW invalid options');this.phase='done';return;}
        this.rows=this.actorNumber===0?[...REVIEW_ACTORS]:[REVIEW_ACTORS[this.actorNumber-1]];this.phase='next';
    }
    private cleanup():void{
        ++this.token;this.renderer?.dispose();this.renderer=null;
        if(this.stage?.isValid){this.stage.active=false;this.stage.destroy();}this.stage=null;this.actorRoot=null;this.staticNode=null;this.caption=null;
        for(const f of this.owned){try{f.decRef?.();}catch(e){console.error('DEV1215_REVIEW release error',String(e));}}this.owned=[];
    }
    private retain(f:Frame):void{if(f.addRef&&f.decRef){f.addRef();this.owned.push(f);}}
    private finishActor(reason=''):void{
        if(this.phase!=='loading'&&this.phase!=='playing')return;
        const result:Result={actor:this.rows[this.index].id,status:reason?'failed':'loaded_and_exercised',files:this.loaded,poses:this.pose,reason};
        this.results.push(result);console.log('DEV1215_REVIEW_ACTOR '+JSON.stringify(result));this.cleanup();this.index++;this.phase='next';
    }
    private begin():void{
        if(this.index>=this.rows.length){this.phase='done';console.log('DEV1215_REVIEW_RESULT '+JSON.stringify({contract:REVIEW_CONTRACT_SHA,groundingPreview:this.previewGrounding,results:this.results,visualApproval:false,nativeRenderVerified:false}));return;}
        const a=this.rows[this.index],token=++this.token;this.phase='loading';this.elapsed=0;this.pose=0;this.loaded=0;
        const current=()=>token===this.token&&this.phase==='loading'&&this.node.isValid;
        let rig:CutoutRig|null=null,parts:Frame[]=[],images:Frame[]=new Array(3),pending=4;
        const verify=(f:Frame,w:number,h:number)=>f?.originalSize?.width===w&&f?.originalSize?.height===h;
        const ready=()=>{
            if(!current()||--pending!==0)return;
            try{
                if(!rig)throw Error('missing rig');
                this.stage=this.makeNode(this.node,'DEV1215_ReviewStage',0,0);const stage=this.stage;
                this.caption=this.label(stage,'Caption',0,155,620,a.name+' / '+a.id);
                const line=this.makeNode(stage,'GroundLine',0,-20.48);const g=line.addComponent(Graphics);g.strokeColor=new Color(160,160,160,255);g.lineWidth=1;g.moveTo(-250,0);g.lineTo(250,0);g.stroke();
                const geom=actorArtGeometry(128);this.staticNode=this.image(stage,'Static',-115,geom.y,geom.size,geom.size,images[0]);
                this.actorRoot=this.makeNode(stage,'Dynamic',115,geom.footY);this.renderer=new CocosBattleCutout(this.actorRoot,rig,parts,this.previewGrounding);
                this.label(stage,'StaticLabel',-115,-50,200,'Static');this.label(stage,'DynamicLabel',115,-50,200,'Cutout');
                const av=images[1].originalSize,pt=images[2].originalSize;this.image(stage,'Avatar',-190,-125,64,64*av.height/av.width,images[1]);this.image(stage,'Portrait',190,-125,82,82*pt.height/pt.width,images[2]);
                this.phase='playing';this.elapsed=this.secondsPerPose;
            }catch(e){this.finishActor(String(e));}
        };
        loadCutout(a.model,MOTIONS,current,(r,f,reason)=>{
            if(!current())return;
            if(!r||r.slots.length!==a.parts.length||f.length!==a.parts.length||r.slots.some((s,i)=>s.name!==a.parts[i][0]||!verify(f[i],a.parts[i][1],a.parts[i][2]))){this.finishActor(reason||'rig/part dimensions or order mismatch');return;}
            try{rig=r;parts=f;for(const frame of f)this.retain(frame);this.loaded+=f.length+1;ready();}catch(e){this.finishActor(String(e));}
        });
        for(let i=0;i<a.images.length;i++){
            if(!current())break;const [p,w,h]=a.images[i];
            try{resources.load(p+'/spriteFrame',SpriteFrame,(err,f)=>{if(!current()||images[i])return;if(err||!f||!verify(f,w,h)){this.finishActor('image load/size mismatch '+p);return;}try{images[i]=f;this.retain(f);this.loaded++;ready();}catch(e){this.finishActor(String(e));}});}catch(e){this.finishActor(String(e));}
        }
    }
    update(dt:number):void{
        if(this.phase==='next'){this.begin();return;}
        if(!Number.isFinite(dt)||dt<0)return;
        this.elapsed+=dt;if(this.phase==='loading'){if(this.elapsed>=20)this.finishActor('load timeout');return;}
        if(this.phase!=='playing'||this.elapsed<this.secondsPerPose)return;this.elapsed=0;
        if(this.pose>=MOTIONS.length*3){this.finishActor();return;}
        try{
            const motion=MOTIONS[Math.floor(this.pose/3)],sample=this.pose%3,sign=sample===2?-1:1;
            if(sample===0)this.renderer!.setAnimation(0,motion,motion==='idle');
            if(motion==='idle'){if(sample>0)this.renderer!.tick(.0625);}else this.renderer!.seekProgress(sample/2);
            this.actorRoot!.setScale(sign,1);this.staticNode!.setScale(sign,1);
            this.caption!.string=this.rows[this.index].name+' / '+motion+' / '+(motion==='idle'?'tick '+sample:String(sample/2))+' / '+(sign===1?'right':'left');this.pose++;
        }catch(e){this.finishActor(String(e));}
    }
    onDestroy():void{this.phase='done';this.cleanup();}
}
