"""Phase 5A1: presentation-only journal. Called inside the battle transaction.
No client-provided event or snapshot is ever used as authority.
"""
import json
import zlib

# Presentation history only. Authoritative commands and idempotency receipts are never pruned.
RETAIN_STEPS = 64
PAGE_RECORD_BYTES = 512 * 1024
COMPRESS_MIN_BYTES = 1024

def encode_record(record, canonical):
    text = canonical(record)
    raw = text.encode("utf-8")
    if len(raw) >= COMPRESS_MIN_BYTES:
        packed = zlib.compress(raw, level=6)
        if len(packed) < len(raw):
            return packed
    return text

def decode_record(value):
    # Existing databases store JSON TEXT; new records may use SQLite BLOB.
    if isinstance(value, bytes):
        raw = zlib.decompress(value)
    elif isinstance(value, str):
        raw = value.encode("utf-8")
    else:
        raise RuntimeError("invalid presentation record encoding")
    return json.loads(raw), len(raw)

# Receipts must survive presentation-window pruning. For an action response, the
# exact same battle snapshot is present twice; omit the duplicate only in the
# stored envelope and reconstruct it before returning the original response.
RECEIPT_MAGIC = b'RHRC1\x00'
TERMINAL_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

def encode_receipt(response, canonical):
    text = canonical(response)
    raw = text.encode('utf-8')
    if len(raw) < COMPRESS_MIN_BYTES:
        return text
    copy = json.loads(text)
    presentation = copy.get('presentation')
    shared = (isinstance(presentation, dict) and 'battle' in copy and
              'battle' in presentation and canonical(presentation['battle']) == canonical(copy['battle']))
    if shared:
        del presentation['battle']
    payload = canonical({'sharedBattle': shared, 'response': copy}).encode('utf-8')
    packed = RECEIPT_MAGIC + zlib.compress(payload, level=6)
    return packed if len(packed) < len(raw) else text

def decode_receipt(value):
    if isinstance(value, str):
        return json.loads(value)
    if not isinstance(value, bytes) or not value.startswith(RECEIPT_MAGIC):
        raise RuntimeError('invalid battle receipt encoding')
    envelope = json.loads(zlib.decompress(value[len(RECEIPT_MAGIC):]))
    response = envelope['response']
    if envelope['sharedBattle'] is True:
        if 'battle' in response['presentation']:
            raise RuntimeError('invalid shared battle receipt')
        response['presentation']['battle'] = response['battle']
    elif envelope['sharedBattle'] is not False:
        raise RuntimeError('invalid shared battle receipt flag')
    return response

def terminal_candidates(db, now, limit=64):
    if type(limit) is not int or not 1 <= limit <= 1000:
        raise ValueError('invalid maintenance limit')
    return [row[0] for row in db.execute("""SELECT s.session_id FROM battle_session s
        WHERE s.status IN ('settled','forfeit','expired') AND s.updated_at <= ?
        AND (EXISTS(SELECT 1 FROM battle_presentation_checkpoint c WHERE c.session_id=s.session_id)
          OR EXISTS(SELECT 1 FROM battle_presentation_batch b WHERE b.session_id=s.session_id))
        ORDER BY s.updated_at,s.session_id LIMIT ?""", (now-TERMINAL_RETENTION_MS,limit))]

def cleanup_terminal(db, now, limit=64):
    # Caller owns transaction. Never touches command history, rewards or idempotency receipts.
    sessions = terminal_candidates(db, now, limit)
    for sid in sessions:
        db.execute('DELETE FROM battle_presentation_batch WHERE session_id=?', (sid,))
        db.execute('DELETE FROM battle_presentation_checkpoint WHERE session_id=?', (sid,))
    return len(sessions)

def prune(db, sid, step):
    cutoff = step - RETAIN_STEPS
    if cutoff <= 0:
        return
    boundary = at(db, sid, cutoff)
    if boundary is None:
        return  # Legacy history may begin after the cutoff.
    db.execute("INSERT INTO battle_presentation_checkpoint VALUES(?,?,?,?) "
               "ON CONFLICT(session_id) DO UPDATE SET step=excluded.step, "
               "engine_cursor=excluded.engine_cursor, session_cursor=excluded.session_cursor",
               (sid, cutoff, boundary["engineSequence"], boundary["sessionSequence"]))
    db.execute("DELETE FROM battle_presentation_batch WHERE session_id=? AND step<=?", (sid, cutoff))

SCHEMA = '''CREATE TABLE IF NOT EXISTS battle_presentation_checkpoint (
 session_id TEXT PRIMARY KEY, step INTEGER NOT NULL, engine_cursor INTEGER NOT NULL,
 session_cursor INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS battle_presentation_batch (
 session_id TEXT NOT NULL, step INTEGER NOT NULL, engine_cursor INTEGER NOT NULL,
 session_cursor INTEGER NOT NULL, batch_json TEXT NOT NULL,
 PRIMARY KEY(session_id,step));'''


def engine_events(result):
    return (result['state'].get('battle') or {}).get('events', [])


def engine_cursor(result):
    return max((e['sequence'] for e in engine_events(result)), default=0)


def cursor(step, engine, session):
    return {'step':step, 'engineSequence':engine, 'sessionSequence':session}


def checkpoint(db, sid, step, result):
    db.execute('INSERT OR IGNORE INTO battle_presentation_checkpoint VALUES(?,?,?,0)',
               (sid,step,engine_cursor(result)))
    return at(db,sid,step)


def at(db,sid,step):
    row=db.execute('SELECT step,engine_cursor,session_cursor FROM battle_presentation_batch WHERE session_id=? AND step=?',(sid,step)).fetchone()
    if row is None:
        row=db.execute('SELECT step,engine_cursor,session_cursor FROM battle_presentation_checkpoint WHERE session_id=? AND step=?',(sid,step)).fetchone()
    return cursor(*row) if row is not None else None


def lifecycle(before,after,command):
    a,b=before['state'],after['state']; out=[]
    def add(kind,**payload):out.append({'type':kind,'payload':payload})
    if a['phase']!=b['phase']:add('phase.changed',**{'from':a['phase'],'to':b['phase']})
    prev={u['unitId']:u for u in (a.get('battle') or {}).get('units',[])}
    for u in (b.get('battle') or {}).get('units',[]):
        uid=u['unitId'];old=prev.get(uid)
        if old is None:continue
        x=a.get('statuses',{}).get(uid,'ready' if old['hp']>0 else 'standby')
        y=b.get('statuses',{}).get(uid,'ready' if u['hp']>0 else 'standby')
        if x!=y:add('activation.status.changed',**{'unitId':uid,'from':x,'to':y})
        if old.get('storyPresence')=='dormant' and u.get('storyPresence') is None:add('unit.spawned',unitId=uid,teamId=u['teamId'],position=u['position'])
        if old.get('storyPresence')!='withdrawn' and u.get('storyPresence')=='withdrawn':add('unit.withdrawn',unitId=uid)
    opt=command.get('options',{}); oid=opt.get('objectId'); aid=opt.get('interactionActionId')
    if command.get('kind')=='interact' and isinstance(oid,str) and isinstance(aid,str):
        key=oid+':'+aid
        if key in b.get('interactedIds',[]) and key not in a.get('interactedIds',[]):add('interaction.completed',objectId=oid,actionId=aid)
    if a['outcome']!=b['outcome']:add('battle.outcome.changed',**{'from':a['outcome'],'to':b['outcome']})
    return out


def append(db,sid,step,before,after,command,canonical):
    base=checkpoint(db,sid,step-1,before)
    if base is None:raise RuntimeError('presentation journal gap')
    e=sorted((e for e in engine_events(after) if e['sequence']>base['engineSequence']),key=lambda x:x['sequence'])
    if len({x['eventId'] for x in e})!=len(e) or len({x['sequence'] for x in e})!=len(e):raise RuntimeError('duplicate authoritative event')
    if engine_cursor(before)!=base['engineSequence'] or engine_cursor(after)<base['engineSequence']:raise RuntimeError('presentation engine cursor mismatch')
    s=lifecycle(before,after,command)
    for i,x in enumerate(s,base['sessionSequence']+1):x.update(eventId=f'{sid}:session-event:{i}',sequence=i)
    end=cursor(step,engine_cursor(after),base['sessionSequence']+len(s))
    batch={'sessionId':sid,'batchId':f'{sid}:step:{step}','revision':(after['state'].get('battle') or {}).get('revision',0),
           'engineRange':{'fromSequence':e[0]['sequence'],'toSequence':e[-1]['sequence']} if e else None,'engineEvents':e,'sessionEvents':s}
    record={'fromCursor':base,'toCursor':end,'batch':batch,'battle':after}
    db.execute('INSERT INTO battle_presentation_batch VALUES(?,?,?,?,?)',(sid,step,end['engineSequence'],end['sessionSequence'],encode_record(record,canonical)))
    prune(db,sid,step)
    return record


def page(db,sid,step,result,requested,limit):
    # Lazily replay the authoritative final snapshot only for a reset or last page.
    # Intermediate pages carry the immutable snapshots already committed with their events.
    cached = None
    def final():
        nonlocal cached
        if cached is None:
            cached = result() if callable(result) else result
        return cached
    end=at(db,sid,step) or checkpoint(db,sid,step,final())
    if end is None:
        raise RuntimeError('presentation journal gap')
    def authoritative():
        value=final()
        if engine_cursor(value)!=end['engineSequence']:
            raise RuntimeError('presentation final cursor mismatch')
        return value
    if requested is None or at(db,sid,requested['step'])!=requested or requested['step']>step:
        return {'reset':True,'cursor':end,'records':[],'hasMore':False,'battle':authoritative()}
    rows=db.execute('SELECT step,engine_cursor,session_cursor,batch_json FROM battle_presentation_batch WHERE session_id=? AND step>? AND step<=? ORDER BY step LIMIT ?', (sid,requested['step'],step,limit))
    records=[]; last=requested; size=0
    for row_step,engine,session,value in rows:
        record,raw_size=decode_record(value)
        # One oversized record is allowed so that a large battle can always make progress.
        if records and size+raw_size>PAGE_RECORD_BYTES:
            break
        if row_step!=last['step']+1 or record['fromCursor']!=last or record['toCursor']!=cursor(row_step,engine,session):
            raise RuntimeError('presentation journal gap or cursor mismatch')
        records.append(record);last=record['toCursor'];size+=raw_size
    if not records and requested!=end:
        raise RuntimeError('presentation journal gap')
    more=last!=end
    return {'reset':False,'cursor':last,'records':records,'hasMore':more,**({} if more else {'battle':authoritative()})}
