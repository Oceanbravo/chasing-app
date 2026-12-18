"""手動唯讀查詢。僅輸出白名單資料，不記錄請求網址、金鑰或回應原文。"""
import datetime as dt
import http.client
import json
import os
import re
import subprocess
import ssl
import sys
import time
import unicodedata
import urllib.parse as url
import xml.etree.ElementTree as ET

# www 的 301 指向此官方主機，直接連線以免帶密鑰轉址。
HOST = 'kopis.or.kr'
ROOT = '/openApi/restful/'
ART = {'IVE':'IVE|아이브','aespa':'aespa|에스파','TWICE':'TWICE|트와이스'}
DAY = dt.timedelta(days=1)

def artists(text):
    text = unicodedata.normalize('NFKC',text)
    return {a for a,pattern in ART.items() if re.search(r'(?<![^\W_])(?:'+pattern+r')(?![^\W_])',text,re.I)}

def cast_artists(text):
    # KOPIS 常以成員本名列出演員。要求至少三名不同成員完整匹配，
    # 並在 collect 另與列表及詳情團名取交集，單人同名不算。
    found=artists(text)
    members={re.sub(r'\s+','',s) for s in re.split(r'[,;/、]',text)}
    if len(members & {'이현서','김가을','안유진','나오이레이','장원영','김지원'})>=3:
        found.add('IVE')
    return found

def windows(start):
    # 首尾均計算，共九十天。
    for offset in range(0,90,31):
        yield start+offset*DAY,start+min(offset+30,89)*DAY

def readkey():
    value=os.environ.pop('KOPIS_API_KEY','').strip()
    if not value and sys.platform=='darwin':
        value=subprocess.run(['/usr/bin/security','find-generic-password','-s','KOPIS_API_KEY','-a','kamenlai','-w'],
                             stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True).stdout.strip()
    if not value:
        raise RuntimeError('KEY_MISSING')
    return value

def connect():
    ctx=ssl.create_default_context()
    ctx.maximum_version=ssl.TLSVersion.TLSv1_2
    for attempt in range(5):
        c=http.client.HTTPSConnection(HOST,timeout=18,context=ctx)
        try:
            c.connect()
            return c
        except (ssl.SSLEOFError,ConnectionResetError):
            c.close()
            if attempt==4:
                raise
            time.sleep(1)

def parse(raw):
    if not raw or len(raw)>4000000 or b'<!' in raw.replace(b'<![CDATA[',b'') or b'\x00' in raw:
        raise RuntimeError('XML_REJECTED')
    root=ET.fromstring(raw)
    if root.tag!='dbs' or any(x.tag!='db' for x in root):
        raise RuntimeError('API_OR_KEY_REJECTED')
    if root.find('.//returncode') is not None:
        raise RuntimeError('KEY_REJECTED' if root.findtext('.//returncode')=='02' else 'API_ERROR')
    return list(root)

def request(key,path,**params):
    # 完成憑證及主機驗證才組合查詢。禁止重新導向及明文降級。
    time.sleep(.5)
    c=connect()
    try:
        c.request('GET',ROOT+path+'?'+url.urlencode(dict(service=key,**params)))
        r=c.getresponse()
        if r.status!=200:
            raise RuntimeError('API_HTTP_'+str(r.status))
        raw=r.read(4000001)
        if key.encode() in raw or url.quote_plus(key).encode() in raw:
            raise RuntimeError('RESPONSE_REDACTED')
        return parse(raw)
    finally:
        c.close()

def val(row,k):
    return (row.findtext(k) or '').strip()

def ident(s):
    if not re.fullmatch('[A-Za-z0-9_-]{1,50}',s):
        raise RuntimeError('INVALID_ID')
    return s

def pages(key,path,start,end,after):
    seen=set()
    for page in range(1,1001):
        opts=dict(stdate=start.strftime('%Y%m%d'),eddate=end.strftime('%Y%m%d'),shcate='CCCD',rows=100,cpage=page)
        if after:
            opts['afterdate']=after
        rows=request(key,path,**opts)
        ids=tuple(ident(val(r,'mt20id')) for r in rows)
        if ids in seen or len(rows)>100:
            raise RuntimeError('PAGE_ERROR')
        seen.add(ids)
        yield from rows
        if len(rows)<100:
            return
    raise RuntimeError('PAGE_LIMIT')

def detail(key,path,k,id_):
    rows=request(key,path+'/'+ident(id_))
    if len(rows)!=1 or val(rows[0],k)!=id_:
        raise RuntimeError('DETAIL_MISMATCH')
    return rows[0]

def date(s):
    return dt.date.fromisoformat(s.replace('.','-'))

def collect(key,today,after=None):
    candidates={}; venues={}; results=[]; counts={}
    for period,start in [('future',today),('past',today-90*DAY)]:
        for path in ('pblprfr','prffest'):
            found=set()
            for lo,hi in windows(start):
                for row in pages(key,path,lo,hi,after):
                    code=val(row,'mt20id')
                    found.add(code)
                    # 標題篩選後仍需詳情演員相交，排除 LIVE、演唱會翻跳等。
                    if artists(val(row,'prfnm')):
                        candidates[code]=row
            counts[period+'_'+path]=len(found)
    for code,row in candidates.items():
        x=detail(key,'pblprfr','mt20id',code)
        names=artists(val(x,'prfnm')) & cast_artists(val(x,'prfcast')) & artists(val(row,'prfnm'))
        if not names or re.search('tribute|cover|커버|헌정',val(x,'prfnm'),re.I):
            continue
        fields='mt20id prfnm prfpdfrom prfpdto prfcast dtguidance prfage pcseguidance fcltynm updatedate prfstate mt10id'
        item={k:val(x,k) for k in fields.split()}
        lo,hi=date(item['prfpdfrom']),date(item['prfpdto'])
        if hi<lo:
            raise RuntimeError('DATE_RANGE')
        if hi<today-90*DAY or lo>=today+90*DAY:
            continue
        venue=item['mt10id']
        if venue:
            if venue not in venues:
                v=detail(key,'prfplc','mt10id',venue)
                venues[venue]={k:val(v,k) for k in ['fcltynm','adres']}
            item['venue']=venues[venue]
        links=[]
        for z in x.findall('.//relate'):
            href=val(z,'relateurl')
            u=url.urlsplit(href)
            if u.scheme=='https' and u.hostname and not u.username and not u.password and val(z,'relatenm'):
                links.append(dict(relatenm=val(z,'relatenm'),relateurl=href))
        item.update(links=links,artists=sorted(names),verifiedAt=dt.datetime.now(dt.timezone.utc).isoformat(),
                    periods=[p for p,ok in [('past',lo<today),('future',hi>=today)] if ok])
        results.append(item)
    return dict(counts=counts,records=results,afterdate=after,asOf=str(today))

def main():
    # 預檢失敗時不存取鑰匙圈。金鑰不作為命令列參數。
    after=sys.argv[1] if len(sys.argv)>1 else None
    if after:
        dt.datetime.strptime(after,'%Y%m%d')
    c=connect()
    c.close()
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date()
    key=readkey()
    data=collect(key,today,after)
    output=json.dumps(data,ensure_ascii=False)
    if key in output:
        raise RuntimeError('RESPONSE_REDACTED')
    if not sum(data['counts'].values()):
        raise RuntimeError('EMPTY_OR_UNVERIFIED')
    print(output)

if __name__=='__main__':
    try:
        main()
    except Exception as exc:
        # 不回顯未受控錯誤字串。
        reason=str(exc) if type(exc) is RuntimeError and re.fullmatch('[A-Z_0-9]+',str(exc)) else type(exc).__name__
        sys.exit('KOPIS STOP '+reason)
