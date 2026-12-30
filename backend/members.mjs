import {existsSync,readFileSync,writeFileSync,renameSync} from "node:fs";

export function members(file, defaultHook) {
  const records = new Map((existsSync(file) ? JSON.parse(readFileSync(file,"utf8")) : []).map(r=>[r.id,r]));
  const list = () => [...records.values()];
  function store(record) {
    const next = new Map(records).set(record.id,record);
    writeFileSync(file+".tmp",JSON.stringify([...next.values()]),{mode:0o600});
    renameSync(file+".tmp",file);
    records.set(record.id,record);
  }
  function register(user) {
    const current = records.get(user.id);
    if (!current || current.email !== user.email) {
      store({id:user.id,disabled:false,path:"",...current,email:user.email});
    }
    return !records.get(user.id).disabled;
  }
  function update({id,path,disabled}) {
    const record = records.get(id);
    if (!record || typeof path !== "string" || typeof disabled !== "boolean") throw Error("Unknown user or invalid settings.");
    if (path && !/^webhook(-test)?\/[a-zA-Z0-9_-]{1,100}$/.test(path)) throw Error("Use webhook/name or webhook-test/name.");
    if (path) {
      const slug = path.split("/")[1].toLowerCase();
      const reserved = [defaultHook.pathname,...list().filter(r=>r.id!==id).map(r=>r.path)];
      if (reserved.some(p=>p.replace(/\/+$/,"").split("/").pop().toLowerCase()===slug)) throw Error("Choose a unique webhook for this user.");
    }
    store({...record,path,disabled});
  }
  function route({role,userId}) {
    if (role === "admin") return defaultHook;
    const record = records.get(userId);
    if (!record || record.disabled || !record.path) return null;
    const target = new URL("/"+record.path,defaultHook.origin);
    if (target.pathname.split("/").pop().toLowerCase()===defaultHook.pathname.replace(/\/+$/,"").split("/").pop().toLowerCase()) return null;
    return target;
  }
  return {register,update,list,route,active:id=>records.get(id)?.disabled===false};
}
