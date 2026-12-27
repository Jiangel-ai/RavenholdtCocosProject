"""A14-02-R1 authenticated, offline logical SQLite transfer and MySQL gap audit.
Never rebinds a database, activates a release, or connects to MySQL.
"""
from __future__ import annotations
import argparse
from contextlib import closing
import hashlib
import re
import sqlite3
import sys
import time
from pathlib import Path
from . import recovery as r
from .schema_review import PROPOSALS
from ..online import managed_release as m


def proposal_index():
    result={}
    for name in PROPOSALS:
        for table in re.findall(r'^\s*CREATE TABLE\s+(\w+)\s*\(', (Path(__file__).parent/name).read_text(encoding='utf8'),re.I|re.M):
            m.need(table not in result,'DUPLICATE_MYSQL_PROPOSAL');result[table]=name
    return result


def checked_snapshot(folder,realm,cfg,secret):
    m.need(isinstance(getattr(cfg,"managed_scope",None),str) and re.fullmatch(r"(?:development|test)\.(?:cn|global)\.[0-9a-f]{64}",cfg.managed_scope),"MANAGED_LOCAL_SCOPE_REQUIRED")
    folder=m.private_dir(folder)
    for n in ('manifest.json','snapshot.sqlite3'):m.regular(folder/n,private=True)
    return r.verified_manifest(folder,realm,cfg,secret)


def audit(db,inventory):
    proposals=proposal_index();objects=r.schema(db);rows=[]
    for typ,name,_,sql in objects:
        if typ!='table' or name.startswith('sqlite_'):continue
        columns=[{'name':x[1],'type':x[2],'notNull':bool(x[3]),'pkOrder':x[5],'hidden':x[6]} for x in db.execute('PRAGMA table_xinfo('+r.quote(name)+')')]
        fk=[{'target':x[2],'from':x[3],'to':x[4],'onUpdate':x[5],'onDelete':x[6]} for x in db.execute('PRAGMA foreign_key_list('+r.quote(name)+')')]
        indexes=[{'name':x[1],'unique':bool(x[2]),'partial':bool(x[4])} for x in db.execute('PRAGMA index_list('+r.quote(name)+')')]
        flags=[]
        if re.search(r'\bDEFERRABLE\b',sql,re.I):flags.append('deferred_fk_requires_redesign')
        if any(x['partial'] for x in indexes):flags.append('partial_index_requires_redesign')
        if re.search(r'\bAUTOINCREMENT\b',sql,re.I):flags.append('auto_increment_review')
        if any(x['type'].upper()=='BLOB' for x in columns):flags.append('binary_type_review')
        if any(x['hidden'] for x in columns):flags.append('generated_column_review')
        if not any(x['pkOrder'] for x in columns):flags.append('no_declared_primary_key')
        rows.append({'table':name,'rows':inventory['tables'][name]['rows'],'columns':columns,'foreignKeys':fk,'indexes':indexes,'flags':flags,'mysqlProposal':proposals.get(name),'status':'name_match_unverified' if name in proposals else 'missing_proposal'})
    return {'tables':rows,'counts':{'tables':len(rows),'nameMatches':sum(x['mysqlProposal'] is not None for x in rows),'missingProposals':sum(x['mysqlProposal'] is None for x in rows)},'proposalOnlyTables':sorted(set(proposals)-{x['table'] for x in rows}),'productionReady':False,'activationAllowed':False,'mysqlExecuted':False,'blockers':['MYSQL_ADAPTER_AND_TARGET_SCHEMA_UNVERIFIED','DEFERRED_CONSTRAINT_AND_INDEX_SEMANTICS_UNVERIFIED','AUTH_KEY_ROTATION_AND_TEST_IDENTITY_EXCLUSION_REQUIRED','CROSS_RELEASE_MIGRATION_NOT_IMPLEMENTED','OFFLINE_RECONCILIATION_AND_APPROVAL_REQUIRED']}


def plan(folder,realm,cfg,secret):
    p=checked_snapshot(folder,realm,cfg,secret)
    with r.read_db(Path(folder)/'snapshot.sqlite3') as db:
        db.execute('BEGIN'); actual=r.inventory(db,realm,cfg);m.need(actual==p['inventory'],'SNAPSHOT_CHANGED')
        result=audit(db,actual)
    return {'schemaVersion':1,'scope':cfg.managed_scope,'sourceSha256':p['sha256'],'schemaSha256':actual['schemaSha256'],**result}


def logical_transfer(folder,out,realm,cfg,secret):
    """Load a fresh shadow DB by SQL row transfer, not byte-copy. Same scope only."""
    p=checked_snapshot(folder,realm,cfg,secret);out=m.external_path(out);m.private_dir(out.parent)
    out.mkdir(mode=0o700);target=out/'shadow.incomplete.sqlite3';m.new_file(target,b'')
    source=Path(folder)/'snapshot.sqlite3'
    with r.read_db(source) as src,closing(sqlite3.connect(target,isolation_level=None)) as dst:
        src.execute('BEGIN');before=r.inventory(src,realm,cfg);m.need(before==p['inventory'],'SNAPSHOT_CHANGED')
        objects=r.schema(src);tables=[x for x in objects if x[0]=='table' and not x[1].startswith('sqlite_')]
        internal=[x[1] for x in objects if x[0]=='table' and x[1].startswith('sqlite_')]
        m.need(set(internal)<={'sqlite_sequence'},'UNSUPPORTED_INTERNAL_TABLE')
        dst.execute('PRAGMA foreign_keys=OFF');dst.execute('BEGIN IMMEDIATE')
        for pragma in ('user_version','application_id'):
            dst.execute(f'PRAGMA {pragma}={int(src.execute(f"PRAGMA {pragma}").fetchone()[0])}')
        try:
            for _,name,_,sql in tables:
                m.need(not any(x[6] for x in src.execute('PRAGMA table_xinfo('+r.quote(name)+')')),'GENERATED_COLUMN_REVIEW_REQUIRED')
                dst.execute(sql)
            for _,name,_,sql in tables:
                q=r.quote(name);cols=[x[1] for x in src.execute('PRAGMA table_info('+q+')')]
                # Preserve rowid on ordinary tables, including composite-primary-key tables.
                if not re.search(r'\bWITHOUT\s+ROWID\b',sql,re.I):
                    alias=next((x for x in ('rowid','_rowid_','oid') if x.lower() not in {c.lower() for c in cols}),None)
                    m.need(alias is not None,'ROWID_ALIAS_REVIEW_REQUIRED')
                    pk=[x for x in src.execute('PRAGMA table_info('+q+')') if x[5]]
                    if not (len(pk)==1 and pk[0][2].upper()=='INTEGER' and not re.search(r'PRIMARY\s+KEY\s+DESC',sql,re.I)):
                        cols=[alias]+cols
                names=','.join(map(r.quote,cols));cursor=src.execute(f'SELECT {names} FROM {q}')
                while True:
                    batch=cursor.fetchmany(256)
                    if not batch:break
                    dst.executemany(f'INSERT INTO {q} ({names}) VALUES ({",".join("?" for _ in cols)})',batch)
            # Verify implicit row identities in addition to the column-value inventory.
                if not re.search(r'\bWITHOUT\s+ROWID\b',sql,re.I):
                    rowid_sql=f'SELECT {r.quote(alias)},'+','.join(map(r.quote,[x[1] for x in src.execute("PRAGMA table_info("+q+")")]))+f' FROM {q} ORDER BY {r.quote(alias)}'
                    from itertools import zip_longest
                    sentinel=object()
                    m.need(all(a==b for a,b in zip_longest(src.execute(rowid_sql),dst.execute(rowid_sql),fillvalue=sentinel)),'ROWID_TRANSFER_MISMATCH')
            if 'sqlite_sequence' in internal:
                dst.execute('DELETE FROM sqlite_sequence');dst.executemany('INSERT INTO sqlite_sequence(name,seq) VALUES (?,?)',src.execute('SELECT name,seq FROM sqlite_sequence'))
            for kind in ('index','view','trigger'):
                for typ,name,_,sql in objects:
                    if typ==kind:dst.execute(sql)
            m.need(r.inventory(dst,realm,cfg)==before,'LOGICAL_TRANSFER_MISMATCH')
            dst.execute('COMMIT')
        except BaseException:
            if dst.in_transaction:dst.execute('ROLLBACK')
            raise
        dst.execute('PRAGMA foreign_keys=ON')
    m.need(r.inspect(target,realm,cfg)==before,'POST_LOAD_MISMATCH')
    # Same-scope shadow is never activated. Revoke old sessions just as recovery does.
    with r.transaction(target) as db:
        revoked=r.invalidate_auth(db,int(time.time()*1000));after=r.inventory(db,realm,cfg)
        m.need(before['schemaSha256']==after['schemaSha256'],'UNEXPECTED_SCHEMA_CHANGE')
        m.need(set(before['tables'])==set(after['tables']) and all(after['tables'][k]==v for k,v in before['tables'].items() if k not in revoked),'UNEXPECTED_BUSINESS_CHANGE')
    m.need(r.inspect(target,realm,cfg)==after,'POST_REVOKE_MISMATCH')
    m.need(checked_snapshot(folder,realm,cfg,secret)==p,'SOURCE_CHANGED')
    final=out/'shadow.sqlite3';target.rename(final)
    report={'schemaVersion':1,'scope':cfg.managed_scope,'sourceSha256':p['sha256'],'shadowSha256':r.sha(final),'schemaSha256':before['schemaSha256'],'tablesVerified':len(before['tables']),'rowsVerified':sum(t['rows'] for t in before['tables'].values()),'invalidatedAuth':revoked,'businessTablesUnchanged':True,'productionReady':False,'activationAllowed':False,'mysqlExecuted':False,'crossReleaseMigrated':False}
    m.new_file(out/'report.json',m.canonical(report));return report


def main(argv=None):
    a=argparse.ArgumentParser(description=__doc__);a.add_argument('operation',choices=('plan','logical'));a.add_argument('--file',required=True);a.add_argument('--pub',required=True);a.add_argument('--pin',required=True);a.add_argument('--workspace',required=True);a.add_argument('--name',required=True);a.add_argument('--out',required=True);args=a.parse_args(argv)
    try:
        m.need(re.fullmatch(r'[a-zA-Z0-9_-]{1,64}',args.name),'INVALID_BACKUP_NAME');p,release=m.verify(args.file,args.pub,args.pin);secrets=m.credentials(p,release);folder,path=m.workspace(args.workspace,p,release);realm,cfg=m.config(p,release,path,secrets)
        backup=folder/('backup-'+args.name)
        if args.operation=='plan':
            out=m.external_path(args.out);m.private_dir(out.parent);m.new_file(out,m.canonical(plan(backup,realm,cfg,secrets[3])))
        else:logical_transfer(backup,args.out,realm,cfg,secrets[3])
        print('OFFLINE_REHEARSAL_ONLY: productionReady=false activationAllowed=false');return 0
    except Exception:
        print('MIGRATION_REFUSED: verify authenticated snapshot, scope, schema and private paths',file=sys.stderr);return 2

if __name__=='__main__':raise SystemExit(main())
