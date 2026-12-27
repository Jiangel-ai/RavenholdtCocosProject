"""Confirmed launch capacity, not a real hero roster. No production activation."""
from dataclasses import dataclass, asdict
from collections import Counter
import hashlib,json,re
from .summon import Hero,Pool,DUPLICATE,require

def digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode()).hexdigest()

def ident(v):return type(v) is str and re.fullmatch(r'[A-Za-z0-9_.:-]{1,100}',v) is not None

@dataclass(frozen=True)
class Member:
    id:str
    rarity:str
    story_gift:bool=False
    def __post_init__(self):
        require(ident(self.id) and self.rarity in DUPLICATE and type(self.story_gift) is bool,'INVALID_MEMBER')
        require(not self.story_gift or self.rarity=='SR','INVALID_GIFT_RARITY')

@dataclass(frozen=True)
class LaunchCatalog:
    members:tuple[Member,...]
    def __post_init__(self):
        require(type(self.members) is tuple and all(isinstance(m,Member) for m in self.members),'INVALID_CATALOG')
        require(len({m.id for m in self.members})==len(self.members),'DUPLICATE_CATALOG_ID')
        require(Counter(m.rarity for m in self.members)=={'R':5,'S':10,'SR':12},'LAUNCH_COUNTS_REQUIRED')
        require(sum(m.story_gift for m in self.members)==4,'FOUR_STORY_SR_REQUIRED')
    def validate_expansion(self,members):
        require(type(members) is tuple and all(isinstance(m,Member) for m in members),'INVALID_CATALOG')
        by={m.id:m for m in members};require(len(by)==len(members),'DUPLICATE_CATALOG_ID')
        require(all(by.get(m.id)==m for m in self.members),'LAUNCH_ROSTER_FROZEN')
        require(all(m.rarity=='SR' for m in members if m.id not in {h.id for h in self.members}),'NO_NEW_R_OR_S')
        return by
    def unlock_cost(self,hero_id):
        require(hero_id in {m.id for m in self.members},'UNKNOWN_HERO');return DUPLICATE[next(m.rarity for m in self.members if m.id==hero_id)]

@dataclass(frozen=True)
class Period:
    id:str
    kind:str
    starts:int
    ends:int
    members:tuple[str,...]
    featured:tuple[str,...]=()
    wish_options:tuple[str,...]=()
    def __post_init__(self):
        require(ident(self.id) and self.kind in ('standard','up','wish','newbie'),'INVALID_PERIOD')
        require(type(self.starts) is int and type(self.ends) is int and 0<=self.starts<self.ends,'INVALID_PERIOD_WINDOW')
        for ids in (self.members,self.featured,self.wish_options):require(type(ids) is tuple and all(ident(x) for x in ids) and len(ids)==len(set(ids)),'INVALID_PERIOD_MEMBERS')
    def validate(self,catalog):
        by={m.id:m for m in catalog};require(set(self.members)<=set(by),'UNKNOWN_POOL_HERO')
        require(not any(by[x].story_gift for x in self.members),'STORY_GIFT_EXCLUDED')
        require({by[x].rarity for x in self.members}=={'R','S','SR'},'EMPTY_RARITY')
        sr={x for x in self.members if by[x].rarity=='SR'}
        if self.kind=='wish':require(not self.featured and len(self.wish_options)>=1 and set(self.wish_options)<=sr and len(sr)>=2,'INVALID_WISH_OPTIONS')
        else:
            require(not self.wish_options,'UNEXPECTED_WISH_OPTIONS');self.pool(catalog)
    def pool(self,catalog,wishes=()):
        require(type(wishes) is tuple and len(wishes)==len(set(wishes)),'INVALID_WISH')
        if self.kind=='wish':require(len(wishes) in (1,2) and set(wishes)<=set(self.wish_options),'INVALID_WISH')
        else:require(not wishes,'UNEXPECTED_WISH')
        by={m.id:m for m in catalog};return Pool(self.id,self.kind,tuple(Hero(x,by[x].rarity) for x in self.members),wishes if self.kind=='wish' else self.featured)
    def active(self,now):require(type(now) is int and self.starts<=now<self.ends,'POOL_CLOSED')
    @property
    def version(self):return digest(asdict(self))
