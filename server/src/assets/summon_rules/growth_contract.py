"""Pure validation helpers, no actual roster storage or stat formulas.
Caller must use existing authoritative asset ledger, star costs, battle snapshots.
"""
from dataclasses import dataclass
from .summon import require

@dataclass(frozen=True)
class FragmentSpend:
    hero_id:str
    specific:int
    universal:int
    purpose:str


def unlock_plan(hero_id,owned,specific_balance,required):
    require(type(required) is int and required>0,'UNAPPROVED_UNLOCK_COST')
    require(hero_id not in owned,'HERO_ALREADY_OWNED')
    require(type(specific_balance) is int and specific_balance>=required,'INSUFFICIENT_FRAGMENTS')
    return FragmentSpend(hero_id,required,0,'unlock')


def star_plan(hero_id,owned,star,max_star,required,specific_balance,universal_balance,use_universal):
    require(hero_id in owned,'HERO_NOT_OWNED')
    require(type(star) is int and type(max_star) is int and 1<=star<max_star,'MAX_STAR_OR_INVALID')
    require(type(required) is int and required>0,'UNAPPROVED_STAR_COST')
    require(all(type(x) is int and x>=0 for x in (specific_balance,universal_balance,use_universal)),'INVALID_FRAGMENT_BALANCE')
    require(use_universal<=required and universal_balance>=use_universal and specific_balance>=required-use_universal,'INSUFFICIENT_FRAGMENTS')
    return FragmentSpend(hero_id,required-use_universal,use_universal,'star')


def validate_roster(entries,owned,allowed_slots,required_templates=(),*,min_count=1):
    """Entries are (slot, permanent instance ID); owned maps instance->template.
    Slot/cap/mandatory constraints must be supplied by existing scenario authority.
    Temporary story units are not accepted as owned permanent units.
    """
    entries=tuple(entries);allowed=set(allowed_slots)
    require(type(min_count) is int and 0<=min_count<=len(allowed),'INVALID_MINIMUM')
    require(min_count<=len(entries)<=len(allowed),'INVALID_TEAM_SIZE')
    require(all(isinstance(e,(tuple,list)) and len(e)==2 for e in entries),'INVALID_ENTRY')
    slots=[e[0] for e in entries];ids=[e[1] for e in entries]
    require(len(set(slots))==len(slots) and set(slots)<=allowed,'INVALID_SLOT')
    require(len(set(ids))==len(ids) and set(ids)<=set(owned),'UNOWNED_OR_DUPLICATE_HERO')
    templates=[owned[x] for x in ids]
    require(len(set(templates))==len(templates),'DUPLICATE_TEMPLATE')
    require(set(required_templates)<=set(templates),'MISSING_REQUIRED_HERO')
    return tuple((e[0],e[1],owned[e[1]]) for e in entries)
