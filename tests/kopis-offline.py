# 只驗證控制流程，合成內容不得充當真實命中。
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import kopis as k
today=k.dt.date(2026,12,18)
assert [1+(b-a).days for a,b in k.windows(today)]==[31,31,28]
assert not k.artists('LIVE DIVE Oliver TWICEly 라이브')
assert k.artists('아이브 / aespa / 트와이스')==set(k.ART)
for x in [b'',b'<dbs><db><returncode>02</returncode></db></dbs>',b'<error/>']:
    try:
        k.parse(x)
    except RuntimeError:
        continue
    raise AssertionError('錯誤回應未被阻止')
calls=[]
def page(_,path,**opts):
    calls.append(opts)
    return k.parse(('<dbs>'+''.join('<db><mt20id>T%d</mt20id></db>'%i for i in range(100 if opts['cpage']==1 else 1))+'</dbs>').encode())
k.request=page
assert len(list(k.pages(None,'prffest',today,today,'20261217')))==101
assert [x['cpage'] for x in calls]==[1,2] and all(x['afterdate']=='20261217' for x in calls)
print('PASS 時窗、名稱邊界、XML 拒絕、分頁、增量參數')
# 成員本名不要求含團名，單人同名不可通過。
assert k.cast_artists('이현서, 김가을, 안유진, 나오이 레이, 장원영, 김지원')=={'IVE'}
assert not k.cast_artists('김지원, 안유진')
print('PASS 團體出演者本名與同名反例')
# 節慶標題沒有團名也應查出演者。別名只計一次。
festival=k.parse(b'<dbs><db><prfnm>Countdown</prfnm></db></dbs>')[0]
assert k.needs_detail(festival,'prffest','future')
for group,total in [('IVE',6),('aespa',4),('TWICE',9)]:
    rows=k.MEMBERS[group]
    assert len(rows)==total
    roster=', '.join(r.split('|')[0] for r in rows)
    assert k.confirmed('Festival','Festival',roster)=={group}
    assert k.confirmed('Festival','Festival',group)=={group}
    assert not k.confirmed('Tribute','Tribute',group)
    assert not k.confirmed('Festival','Festival',rows[0].replace('|',','))
    assert not k.confirmed(group,group,'')
assert not k.confirmed('Festival','Festival','LIVE, DIVE, TWICEly')
assert k.confirmed('Festival','Festival','아이브, 에스파, 트와이스')==set(k.ART)
print('PASS 無團名節慶、19 人、同人別名、翻唱及否定反例')
