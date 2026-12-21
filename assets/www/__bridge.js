(function(){var m={},c=URL.createObjectURL.bind(URL);
URL.createObjectURL=function(b){var u=c(b);m[u]=b;return u};
function take(a){var n=a.getAttribute('download'),h=a.href||'';if(n===null)return false;
if(h.indexOf('data:')===0){Android.save(n||'file',h.split(',')[0].slice(5).split(';')[0],h.slice(h.indexOf(',')+1));return true}
var b=m[h];if(!b)return false;var r=new FileReader();r.onload=function(){Android.save(n||'file',b.type,r.result.slice(r.result.indexOf(',')+1))};r.readAsDataURL(b);return true}
var k=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(!take(this))k.call(this)};
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[download]');if(a&&take(a))e.preventDefault()},true)})();
