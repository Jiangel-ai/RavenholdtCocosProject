"""Pure server-side summon planning, no currency or database writes.
All IDs in tests are fixtures. Integrator must commit plans atomically with ledger.
"""
from dataclasses import dataclass
from typing import Callable, Literal
import secrets

RARITIES=('R','S','SR')
DUPLICATE={'R':5,'S':10,'SR':60}
BASE=10_000
Roll=Callable[[int],int]


def require(ok, msg):
    if not ok: raise ValueError(msg)


def rates(misses:int)->tuple[int,int,int]:
    """Basis points in R,S,SR order. Candidate: SR increase comes from R, then S."""
    require(type(misses) is int and 0<=misses<=235,'INVALID_PITY')
    sr=min(BASE,200+max(0,misses-39)*50)
    s=min(1900,BASE-sr)
    return BASE-sr-s,s,sr


@dataclass(frozen=True)
class Hero:
    id:str
    rarity:Literal['R','S','SR']


@dataclass(frozen=True)
class Pool:
    id:str
    kind:Literal['standard','up','wish','newbie']
    heroes:tuple[Hero,...]
    featured:tuple[str,...]=()
    # Confirmed policy. All-SR ten is the unavoidable exception.
    ten_guarantee:Literal['EXACT_S_IF_R_AVAILABLE']='EXACT_S_IF_R_AVAILABLE'

    def __post_init__(self):
        require(type(self.id) is str and bool(self.id) and self.kind in ('standard','up','wish','newbie'),'INVALID_POOL')
        require(type(self.heroes) is tuple and all(isinstance(x,Hero) and type(x.id) is str and x.id and x.rarity in RARITIES for x in self.heroes),'INVALID_HERO')
        require(len({x.id for x in self.heroes})==len(self.heroes),'DUPLICATE_HERO')
        require({x.rarity for x in self.heroes}==set(RARITIES),'EMPTY_RARITY')
        require(type(self.featured) is tuple and len(set(self.featured))==len(self.featured) and set(self.featured)<={x.id for x in self.heroes if x.rarity=='SR'},'INVALID_FEATURED')
        require((self.kind in ('standard','newbie') and not self.featured) or (self.kind=='up' and len(self.featured)==1) or (self.kind=='wish' and len(self.featured) in (1,2)),'INVALID_FEATURED_COUNT')
        require(self.ten_guarantee=='EXACT_S_IF_R_AVAILABLE','INVALID_TEN_GUARANTEE')
        if len(self.featured)==1:
            require(len(self.members('SR'))>=2,'NO_OFF_BANNER_SR')

    def members(self,rarity):return tuple(x for x in self.heroes if x.rarity==rarity)


@dataclass(frozen=True)
class Pity:
    pool_id:str
    misses:int=0
    featured_next:bool=False


@dataclass(frozen=True)
class Draw:
    hero_id:str
    rarity:str
    converted:bool=False
    fragments:int=0
    ten_upgrade:bool=False


@dataclass(frozen=True)
class Plan:
    pool_id:str
    draws:tuple[Draw,...]
    next_pity:Pity
    ticket_cost:int
    newly_owned:tuple[str,...]
    fragment_delta:tuple[tuple[str,int],...]


def roll(n:int,rng:Roll)->int:
    v=rng(n);require(type(v) is int and 0<=v<n,'INVALID_RNG');return v


def choose(items,rng):
    require(bool(items),'EMPTY_SELECTION');return items[roll(len(items),rng)]


def choose_rarity(misses,rng):
    r,s,sr=rates(misses);v=roll(BASE,rng)
    # The SR event is selected first; guarantee processing never discards it.
    return 'SR' if v<sr else 'S' if v<sr+s else 'R'


def pick_hero(pool,rarity,featured_next,rng):
    members=pool.members(rarity)
    if rarity!='SR' or not pool.featured:return choose(members,rng),False
    if len(pool.featured)==2:
        return choose(tuple(h for h in members if h.id in pool.featured),rng),False
    featured=tuple(h for h in members if h.id in pool.featured)
    if featured_next or roll(BASE,rng)<5000:return featured[0],False
    return choose(tuple(h for h in members if h.id not in pool.featured),rng),True


def ten_guarantee(pool,heroes,rng):
    """Only upgrade an R. Preserve natural SRs and their pity state."""
    flags=[False]*len(heroes)
    if len(heroes)!=10:return heroes,flags
    if not any(h.rarity=='S' for h in heroes):
        indexes=[i for i,h in enumerate(heroes) if h.rarity=='R']
        if indexes:
            i=indexes[-1];heroes[i]=choose(pool.members('S'),rng);flags[i]=True
    return heroes,flags


def resolve(heroes,owned,flags):
    require(isinstance(owned,(set,frozenset)) and all(type(x) is str for x in owned),'INVALID_OWNED')
    seen=set(owned);new=[];deltas={};draws=[]
    for h,flag in zip(heroes,flags):
        duplicate=h.id in seen;count=DUPLICATE[h.rarity] if duplicate else 0
        if duplicate:deltas[h.id]=deltas.get(h.id,0)+count
        else:seen.add(h.id);new.append(h.id)
        draws.append(Draw(h.id,h.rarity,duplicate,count,flag))
    return tuple(draws),tuple(new),tuple(sorted(deltas.items()))


def plan_draw(pool:Pool,pity:Pity,owned,count:int,*,rng:Roll=secrets.randbelow)->Plan:
    require(pool.kind!='newbie','NEWBIE_REQUIRES_DRAFT')
    require(type(count) is int and count in (1,10),'INVALID_DRAW_COUNT')
    require(pity.pool_id==pool.id and type(pity.featured_next) is bool,'POOL_STATE_MISMATCH')
    require(not pity.featured_next or len(pool.featured)==1,'INVALID_FEATURED_PITY')
    rates(pity.misses);misses=pity.misses;featured=pity.featured_next;heroes=[]
    for _ in range(count):
        rarity=choose_rarity(misses,rng)
        if rarity=='SR':
            h,featured=pick_hero(pool,rarity,featured,rng);misses=0
        else:
            h=choose(pool.members(rarity),rng);misses+=1
        heroes.append(h)
    heroes,flags=ten_guarantee(pool,heroes,rng)
    draws,new,delta=resolve(heroes,owned,flags)
    return Plan(pool.id,draws,Pity(pool.id,misses,featured),count,new,delta)


@dataclass(frozen=True)
class NewbieDraft:
    pool_id:str
    draft_id:str
    hero_ids:tuple[str,...]
    upgrades:tuple[bool,...]


def draft_newbie(pool:Pool,*,rng:Roll=secrets.randbelow)->NewbieDraft:
    """Confirmed: exactly one SR; remaining 9 conditional R/S, no paid pity."""
    require(pool.kind=='newbie','INVALID_NEWBIE_POOL')
    i=roll(10,rng);heroes=[]
    for j in range(10):
        rarity='SR' if i==j else 'S' if roll(9800,rng)<1900 else 'R'
        heroes.append(choose(pool.members(rarity),rng))
    heroes,flags=ten_guarantee(pool,heroes,rng)
    return NewbieDraft(pool.id,secrets.token_hex(16),tuple(h.id for h in heroes),tuple(flags))


def confirm_newbie(pool:Pool,stored:NewbieDraft,requested_id:str,owned):
    """Only trusted stored draft is accepted. Caller must enforce one-time eligibility,
    newest draft, account binding and atomic entitlement consumption/asset grant."""
    require(pool.kind=='newbie' and stored.pool_id==pool.id and stored.draft_id==requested_id,'NEWBIE_DRAFT_MISMATCH')
    by_id={x.id:x for x in pool.heroes}
    require(len(stored.hero_ids)==len(stored.upgrades)==10 and all(x in by_id for x in stored.hero_ids) and all(type(x) is bool for x in stored.upgrades),'INVALID_STORED_DRAFT')
    heroes=[by_id[x] for x in stored.hero_ids];require(sum(h.rarity=='SR' for h in heroes)==1,'INVALID_NEWBIE_SR_COUNT')
    require(any(h.rarity=='S' for h in heroes),'INVALID_NEWBIE_S_COUNT')
    return resolve(heroes,owned,stored.upgrades)
