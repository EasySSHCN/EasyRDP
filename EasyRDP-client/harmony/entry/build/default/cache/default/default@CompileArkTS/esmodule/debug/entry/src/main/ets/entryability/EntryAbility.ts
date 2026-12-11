import type AbilityConstant from "@ohos:app.ability.AbilityConstant";
import UIAbility from "@ohos:app.ability.UIAbility";
import type Want from "@ohos:app.ability.Want";
import hilog from "@ohos:hilog";
import window from "@ohos:window";
import fs from "@ohos:file.fs";
import { migrateFromPrefs, auditPrefsKeys } from "@bundle:cn.easyrdp.client/entry/ets/common/securestore";
const DOMAIN: number = 0x0000;
const TAG: string = 'easyrdp';
/** 分享打开动作（module.json5 skills 声明；viewData=文件关联，sendData=文本/文件分享） */
const ACTION_VIEW_DATA: string = 'ohos.want.action.viewData';
const ACTION_SEND_DATA: string = 'ohos.want.action.sendData';
/** 通知动作参数键（与 common/bgtask.ets ACTION_KEY 同值，避免跨模块循环依赖故不 import） */
const ACTION_KEY: string = 'easyrdp.action';
export default class EntryAbility extends UIAbility {
    onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onCreate');
        // 凭据加密迁移：老版本 rdp_conn 中的 rdp.pass 明文 → Asset 加密存储（幂等）
        try {
            const moved = migrateFromPrefs(this.context, 'rdp_conn', ['rdp.pass']);
            if (moved > 0) {
                hilog.info(DOMAIN, TAG, 'credential migration done: %{public}d field(s) → asset', moved);
            }
            auditPrefsKeys(this.context, 'rdp_conn', ['rdp.pass']);
        }
        catch (e) {
            hilog.warn(DOMAIN, TAG, 'credential migration failed: %{public}s', (e as Error).message);
        }
        // 方案 §7-3：常驻通知动作（回会话 / 断开全部）——冷启动即分发
        this.dispatchAction(want);
        // 方案 §7-5：系统分享/打开方式（冷启动）
        this.handleShare(want);
    }
    onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onNewWant');
        // 方案 §7-3 / §7-5：热启动（应用在后台/已运行）同样处理通知动作与分享内容
        this.dispatchAction(want);
        this.handleShare(want);
    }
    /** 通知按钮动作 → AppStorage，由 Index @Watch 消费（UI 线程安全） */
    private dispatchAction(want: Want): void {
        const v = want?.parameters?.[ACTION_KEY];
        if (v === undefined || v === null) {
            return;
        }
        const action = `${v}`;
        if (action.length === 0) {
            return;
        }
        AppStorage.setOrCreate('rt.pendingAction', action);
        hilog.info(DOMAIN, TAG, 'want action dispatched: %{public}s', action);
    }
    /** 方案 §7-5 系统分享接入：把分享/关联到的文件复制到应用 cache 沙箱，
     *  再交 pages/TransferPage 走导入向导（预填）。冷/热启动共用本函数。 */
    private handleShare(want: Want): void {
        if (want === undefined || want === null) {
            return;
        }
        const action = want.action ?? '';
        const isView = action === ACTION_VIEW_DATA;
        const isSend = action === ACTION_SEND_DATA;
        if (!isView && !isSend) {
            return;
        }
        // 候选 uri：want.uri 优先；分享多文件时系统放在 ability.params.stream 数组
        let uri = want.uri ?? '';
        if (uri.length === 0) {
            const stream = want.parameters?.['ability.params.stream'];
            if (stream !== undefined && stream !== null) {
                const arr = stream as string[];
                if (Array.isArray(arr) && arr.length > 0) {
                    uri = `${arr[0]}`;
                }
            }
        }
        if (uri.length === 0) {
            hilog.info(DOMAIN, TAG, 'share want without uri (action=%{public}s)', action);
            return;
        }
        try {
            const name = uri.substring(uri.lastIndexOf('/') + 1);
            const safe = name.length > 0 ? name : `shared_${Date.now()}.json`;
            const dir = `${this.context.cacheDir}/share`;
            try {
                fs.mkdirSync(dir, true);
            }
            catch (e) {
            }
            const dst = `${dir}/${safe}`;
            // 用 fd 复制：来源 uri 的临时读权限仅在本次 want 生命周期内有效
            const src = fs.openSync(uri, fs.OpenMode.READ_ONLY);
            const stat = fs.statSync(src.fd);
            const buf = new ArrayBuffer(stat.size);
            fs.readSync(src.fd, buf);
            fs.closeSync(src);
            const out = fs.openSync(dst, fs.OpenMode.READ_WRITE | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
            fs.writeSync(out.fd, buf);
            fs.closeSync(out);
            const prev = AppStorage.get<number>('share.rev') ?? 0;
            AppStorage.setOrCreate('share.file', dst);
            AppStorage.setOrCreate('share.name', safe);
            AppStorage.setOrCreate('share.rev', prev + 1);
            hilog.info(DOMAIN, TAG, 'share imported to sandbox: %{public}s (%{public}d bytes)', safe, stat.size);
        }
        catch (e) {
            hilog.error(DOMAIN, TAG, 'share copy failed: %{public}s', (e as Error).message);
        }
    }
    onDestroy(): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onDestroy');
    }
    onWindowStageCreate(windowStage: window.WindowStage): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onWindowStageCreate');
        // 旋转验收自动化：forcePort=1 经窗口管理器真实旋转到竖屏（mediaquery 收到 change）
        if (AppStorage.get<string>('forcePort') === '1') {
            try {
                const mainWin = windowStage.getMainWindowSync();
                mainWin.setPreferredOrientation(window.Orientation.PORTRAIT).then(() => {
                    hilog.info(DOMAIN, TAG, '%{public}s', 'preferred orientation -> PORTRAIT');
                }).catch((err: Error) => {
                    hilog.error(DOMAIN, TAG, 'setPreferredOrientation failed: %{public}s', err.message);
                });
            }
            catch (e) {
                const err = e as Error;
                hilog.error(DOMAIN, TAG, 'getMainWindowSync failed: %{public}s', err.message);
            }
        }
        // P3 产品化下线：旧单页 pages/RdpConnectPage（92KB）与 RdpPocPage 已从
        // resources/base/profile/main_pages.json 移除装配（文件保留归档），
        // 原 `--ps poc 1` 路由分支一并删除——应用唯一入口为业务首页 Index。
        windowStage.loadContent('pages/Index', (err) => {
            if (err.code) {
                hilog.error(DOMAIN, TAG, 'Failed to load the content. Cause: %{public}s', JSON.stringify(err) ?? '');
                return;
            }
            hilog.info(DOMAIN, TAG, '%{public}s', 'Succeeded in loading the content.');
        });
    }
    onWindowStageDestroy(): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onWindowStageDestroy');
    }
    onForeground(): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onForeground');
    }
    onBackground(): void {
        hilog.info(DOMAIN, TAG, '%{public}s', 'EasyRDP EntryAbility onBackground');
    }
}
