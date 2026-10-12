"""New scoped quiz rules do not alter or claim the frozen HF quality result."""
from datetime import datetime,timezone
from types import SimpleNamespace
import pytest
from backend.assessment_home import assessment_plan

NOW=datetime(2026,10,12,10,tzinfo=timezone.utc)
class Queries:
    clock=staticmethod(lambda:NOW)
    def __init__(self):self.reads=0
    def list_for(self,actor):
        self.reads+=1
        return {'server_now':'2026-10-12T10:00:00Z','assessments':[
            {'id':'QZ-'+('a'*32),'title':'数据库小测','course_name':'Data Management Systems','open_at':'2026-10-12T00:00:00Z','close_at':'2026-10-13T13:00:00Z','attempt':None},
            {'id':'QZ-'+('b'*32),'title':'项目管理测验','course_name':'Project Management','open_at':'2026-10-15T00:00:00Z','close_at':'2026-10-15T13:00:00Z','attempt':{'id':'QA-owned'}}]}
def run(text):
    store=Queries();return assessment_plan(SimpleNamespace(text=text,request_version=7),store,{'role':'student','id':'mine'}),store
def test_existing_home_queries_bypass_new_scope_without_reads():
    result,store=run('今天下午有什么课');assert result is None;assert store.reads==0
@pytest.mark.parametrize('text,title',[('今天有什么测验','数据库小测'),('大后天有什么测验','项目管理测验'),('三天后有哪些测验','项目管理测验'),('开始《数据库小测》','数据库小测')])
def test_grounded_date_and_title_resolution_is_read_only(text,title):
    result,store=run(text);assert result['plans'][0]['candidates'][0]['title']==title;assert len(result['plans'][0]['candidates'])==1;assert store.reads==1;assert result['origin']=='assessment_server_rules';assert result['request_version']==7
def test_unknown_title_does_not_silently_show_unrelated_quiz():
    result,_=run('开始《不存在的测验》');plan=result['plans'][0];assert plan['candidates']==[];assert plan['missing_fields']==['assessment_id']
def test_conflicting_dates_and_multiple_business_do_not_choose_an_attempt():
    for text in ['开始今天和明天的测验','开始数据库小测，另外预约讨论室']:
        result,_=run(text);plan=result['plans'][0];assert plan['status']=='needs_review';assert 'assessment_id' not in plan['fields']
def test_quiz_answer_generation_and_auto_submit_are_rejected():
    for text in ['替我做课堂测验','测验答案给我','自动交卷测验']:
        result,_=run(text);assert result['status']=='invalid_input';assert result['plans'][0]['candidates']==[]
def test_result_query_only_returns_actual_owned_attempt_records():
    result,_=run('查看测验成绩');assert [q['title'] for q in result['plans'][0]['candidates']]==['项目管理测验']
def test_actual_id_prefix_resolves_only_owned_records_and_unknown_id_stays_empty():
    result,_=run('开始测验 QZ-'+('b'*32));assert result['plans'][0]['fields']['assessment_id']=='QZ-'+('b'*32)
    result,_=run('查看测验 QZ-'+('f'*32));assert result['plans'][0]['candidates']==[];assert result['plans'][0]['fields']=={}
