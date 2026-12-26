"""Train a browser-compatible logistic model using exported REAL replay labels.
Usage: python ml/train_model.py labels1.json labels2.json --out model.json
"""
import argparse,json,math
from pathlib import Path
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import precision_score, brier_score_loss
FEATURES=['trend4','trend1','sweepStrength','displacement','gapSize','volumeRatio','orderBlock','premium','volatility','room','short','setupSweep','setupContinuation','setupOrderblock','setupBreakout','tf3','trendRegime']
VERSION='SMC-2.0'
def main():
 p=argparse.ArgumentParser();p.add_argument('files',nargs='+');p.add_argument('--out',default='model.json');p.add_argument('--threshold',type=float,default=.70);a=p.parse_args()
 if not .5<=a.threshold<=.95: raise SystemExit('Threshold must be .5 to .95')
 records={}
 for f in a.files:
  data=json.loads(Path(f).read_text())
  if data.get('source')!='binance' or data.get('version')!=VERSION or data.get('features')!=FEATURES: raise SystemExit(f'Only real matching-version label exports: {f}')
  for r in data['rows']:
   if r['end']<r['time'] or r['label'] not in (0,1):raise SystemExit('Invalid label')
   records[(r['symbol'],r['time'],r.get('setup'),r.get('tf'))]=r
 rows=sorted(records.values(),key=lambda r:r['time'])
 if len(rows)<300:raise SystemExit('At least 300 unique completed real candidates required.')
 # Split on timestamps and purge labels whose outcomes overlap the next split.
 t1=rows[int(len(rows)*.6)]['time'];t2=rows[int(len(rows)*.8)]['time']
 groups=[[r for r in rows if r['time']<t1 and r['end']<t1],[r for r in rows if t1<=r['time']<t2 and r['end']<t2],[r for r in rows if r['time']>=t2]]
 def xy(group):return np.array([[r['features'][k] for k in FEATURES] for r in group],dtype=float),np.array([r['label'] for r in group])
 (X,y),(V,z),(T,w)=map(xy,groups)
 if min(len(X),len(V),len(T))<50 or any(len(set(x))<2 for x in (y,z,w)):raise SystemExit('Each purged split must have at least 50 records and both outcomes.')
 if not all(np.isfinite(x).all() for x in (X,V,T)):raise SystemExit('Invalid feature values')
 scale=StandardScaler().fit(X);clf=LogisticRegression(max_iter=2000,class_weight=None).fit(scale.transform(X),y)
 # Independent validation calibration (Platt) and a never-used test split.
 cal=LogisticRegression(max_iter=2000).fit(clf.decision_function(scale.transform(V)).reshape(-1,1),z)
 logits=clf.decision_function(scale.transform(T));prob=cal.predict_proba(logits.reshape(-1,1))[:,1]
 selected=prob>=a.threshold;n=int(selected.sum());precision=float(w[selected].mean()) if n else 0
 coverage=n/len(w);baseline=float(w.mean());brier=float(brier_score_loss(w,prob))
 # Modest gate, not proof of profitability: meaningful accepted sample and
 # better precision than the unfiltered test baseline. No 90% fabrications.
 approved=bool(n>=20 and precision>baseline and precision>1/3)
 per_setup={}
 for setup in ['sweep','continuation','orderblock','breakout']:
  mask=np.array([r.get('setup')==setup for r in groups[2]],dtype=bool); kept=mask & selected
  base=float(w[mask].mean()) if mask.any() else 0.; prec=float(w[kept].mean()) if kept.any() else 0.; per_setup[setup]={'testCount':int(mask.sum()),'acceptedCount':int(kept.sum()),'precision':prec if kept.any() else None,'baseline':base,'approved':bool(kept.sum()>=10 and prec>base and prec>1/3)}
 approved=bool(approved and any(x['approved'] for x in per_setup.values()))
 output={'version':VERSION,'features':FEATURES,'mean':scale.mean_.tolist(),'scale':scale.scale_.tolist(),'coef':(clf.coef_[0]*cal.coef_[0,0]).tolist(),'intercept':float(clf.intercept_[0]*cal.coef_[0,0]+cal.intercept_[0]),'validation':{'trainCount':len(X),'validationCount':len(V),'testCount':len(T),'acceptedCount':n,'precision':precision,'coverage':coverage,'baseline':baseline,'brier':brier,'threshold':a.threshold,'approved':approved,'perSetup':per_setup}}
 Path(a.out).write_text(json.dumps(output,indent=2));print(json.dumps(output['validation'],indent=2))
 if not approved:print('Model NOT approved. Import is blocked; collect more data and retain rule-based mode.')
if __name__=='__main__':main()
