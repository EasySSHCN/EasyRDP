import type AbilityConstant from "@ohos:app.ability.AbilityConstant";
import UIAbility from "@ohos:app.ability.UIAbility";
import type Want from "@ohos:app.ability.Want";
import hilog from "@ohos:hilog";
import window from "@ohos:window";
import { migrateFromPrefs, auditPrefsKeys } from "@bundle:cn.easyrdp.client/entry/ets/common/securestore";
const DOMAIN: number = 0x0000;
const TAG: string = 'easyrdp';
export default class EntryAbility extends UIAbility {
    // P3 产品化路由：--ps poc 1 → RdpConnectPage（RdpPocPage 保留为 P0 基线页）
    private openPoc: boolean = false;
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
        const pocParam = want?.parameters?.['poc'];
        if (pocParam === '1' || pocParam === 1) {
            this.openPoc = true;
            const pocKeys: string[] = ['pocHost', 'pocPort', 'pocUser', 'pocPass', 'pocHold', 'pocMoveWin',
                'pocRes', 'autoConn', 'autoRe', 'forceLand', 'forcePort', 'clickSmoke',
                'typeSmoke', 'cadSmoke', 'twoWheelSmoke', 'zoomSmoke', 'pocUser2', 'pocPass2'];
            for (const k of pocKeys) {
                const v = want?.parameters?.[k];
                if (v !== undefined) {
                    AppStorage.setOrCreate(k, String(v));
                }
            }
            hilog.info(DOMAIN, TAG, '%{public}s host=%{public}s port=%{public}s', 'POC route requested', want?.parameters?.['pocHost'] === undefined ? '-' : String(want?.parameters?.['pocHost']), want?.parameters?.['pocPort'] === undefined ? '-' : String(want?.parameters?.['pocPort']));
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
        // P3 路由：--ps poc 1 → RdpConnectPage 产品化连接页，不进业务首页（ArkWeb）
        const targetPage = this.openPoc ? 'pages/RdpConnectPage' : 'pages/Index';
        windowStage.loadContent(targetPage, (err) => {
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
