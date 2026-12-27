"""Optional real-browser regression. Requires local Chromium and Python Playwright."""
import argparse, json, os, socket, subprocess, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[2]

def main():
    p=argparse.ArgumentParser();p.add_argument('--chromium',required=True);a=p.parse_args()
    import sys
    sys.path.insert(0,str(ROOT))
    from server.src.battle import economy_review_studio as review, economy_studio as base
    from server.src.battle.studio_release import strict_json
    with tempfile.TemporaryDirectory() as tmp:
        temp=Path(tmp);ctx=base.context();draftfile=ROOT/'server/src/battle/architecture/economy-studio/example-draft.json'
        reward=base.write_release(base.compile_draft(strict_json(draftfile.read_bytes()),ctx),temp)
        rc=review.context(reward,'cn');cat=review.catalog(rc)
        def put(name,data):
            p=temp/name;p.write_bytes(base.canonical(data));return p
        cf=put('catalog.json',cat);df=put('draft.json',review.example(rc));wrong=review.catalog(rc);wrong['joint']['region']='global';wf=put('wrong.json',wrong)
        with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        with (temp/'server.log').open('w') as log:
            proc=subprocess.Popen(['node','tools/story-studio/server.js'],cwd=ROOT,env={**os.environ,'STORY_STUDIO_PORT':str(port)},stdout=log,stderr=subprocess.STDOUT)
            try:
                url=f'http://127.0.0.1:{port}'
                for _ in range(100):
                    try:
                        with urllib.request.urlopen(url+'/economy-review.html',timeout=1) as res:
                            assert res.status==200
                        break
                    except OSError:time.sleep(.05)
                else:raise RuntimeError('local studio not started')
                with sync_playwright() as pw:
                    browser=pw.chromium.launch(executable_path=a.chromium,headless=True,args=['--no-sandbox'])
                    page=browser.new_page(accept_downloads=True,viewport={'width':1280,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                    page.goto(url+'/economy-studio.html');page.get_by_role('link',name='装备属性与新手任务审核').click();page.wait_for_url('**/economy-review.html')
                    assert page.locator('#editor').is_disabled()
                    page.locator('#catalog').set_input_files(cf);page.locator('#draft').set_input_files(df)
                    page.locator('#editor:not([disabled])').wait_for();assert page.locator('#tasks>article').count()==4
                    page.locator('#stages>article').nth(1).get_by_label('金币',exact=True).fill('1525')
                    page.get_by_role('button',name='新增未实现装备提案').click();eq=page.locator('#equipment>article').first
                    eq.get_by_label('hp 基础',exact=True).fill('5');eq.get_by_label('hp 16位掩码',exact=True).fill('32769');eq.get_by_label('审核说明').fill('仅测试')
                    page.get_by_role('button',name='新增道具数值／说明提案').click();item=page.locator('#items>article').first;item.get_by_label('候选说明').fill('仅测试');item.get_by_label('候选经验（非运行值）').fill('150')
                    page.get_by_role('button',name='新增任务',exact=True).click();task=page.locator('#tasks>article').last;task.get_by_label('标题',exact=True).fill('测试任务');task.get_by_label('条件',exact=True).select_option('hallAtLeast');task.get_by_label('大厅等级').fill('3');task.get_by_label('前置任务ID').fill('newbie.hall_two');task.get_by_role('button',name='新增奖励').click();task.get_by_label('奖励类型').select_option('fortressResource');task.get_by_label('奖励',exact=True).select_option('gold');task.get_by_label('数量').fill('100')
                    with page.expect_download() as dl:page.locator('#download').click()
                    exported=temp/'export.json';dl.value.save_as(exported)
                    candidate=review.compile_draft(strict_json(exported.read_bytes()),rc)
                    assert candidate['draft']['jointManifest']['firstClearResources']['story.0-2']['gold']==1525
                    assert candidate['equipmentProjection'][-1]['hp']==7
                    assert candidate['draft']['itemProposals'][0]['proposedEffect']['amount']==150
                    assert candidate['taskTotals']==[{'kind':'fortressResource','templateId':'gold','quality':'','maximum':100}]
                    page.set_viewport_size({'width':390,'height':844});page.locator('#tasks').scroll_into_view_if_needed();assert page.locator('#download').is_enabled()
                    page.locator('#catalog').set_input_files(wf);page.locator('#editor[disabled]').wait_for();assert page.locator('#status').text_content().find('不匹配')>=0
                    page.locator('#catalog').set_input_files(cf);page.locator('#editor:not([disabled])').wait_for();assert page.locator('#stages>article').nth(1).get_by_label('金币',exact=True).input_value()=='1525'
                    assert not errors,errors;browser.close()
                print('PASS: real Chromium local HTTP; navigation/import, stage edits, equipment mask, item proposal, task dependencies and rewards, downloaded draft authoritative compile, mobile viewport controls, region mismatch and recovery; no JS errors')
            finally:
                proc.terminate();proc.wait(timeout=10)
if __name__=='__main__':main()
