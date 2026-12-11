import backgroundTaskManager from "@ohos:resourceschedule.backgroundTaskManager";
import notificationManager from "@ohos:notificationManager";
import wantAgent from "@ohos:app.ability.wantAgent";
import type common from "@ohos:app.ability.common";
import type Want from "@ohos:app.ability.Want";
import type { WantAgent } from "@ohos:app.ability.wantAgent";
import hilog from "@ohos:hilog";
import type { BusinessError } from "@ohos:base";
import { t } from "@bundle:cn.easyrdp.client/entry/ets/common/i18n";
const TAG: string = 'bgtask';
/** 常驻通知 id（固定：更新同一横幅而非叠加） */
const NOTIF_ID: number = 4101;
const BUNDLE: string = 'cn.easyrdp.client';
const ABILITY: string = 'EntryAbility';
/** 通知动作参数键（EntryAbility.onNewWant 消费） */
export const ACTION_KEY: string = 'easyrdp.action';
export const ACTION_SESSIONS: string = 'sessions';
export const ACTION_DISCONNECT_ALL: string = 'disconnectAll';
/** Want.parameters 为 Record<string,Object>：ArkTS 禁止含点号属性名的对象字面量，
 *  故用 Record 变量逐键赋值构造。 */
function paramsOf(action: string): Record<string, Object> {
    const m: Record<string, Object> = {};
    m[ACTION_KEY] = action;
    return m;
}
/** want：回会话（点亮通知主体/按钮 1） */
function wantOpen(): Want {
    const w: Want = {
        bundleName: BUNDLE,
        abilityName: ABILITY,
        parameters: paramsOf(ACTION_SESSIONS)
    };
    return w;
}
/** want：断开全部（按钮 2） */
function wantKill(): Want {
    const w: Want = {
        bundleName: BUNDLE,
        abilityName: ABILITY,
        parameters: paramsOf(ACTION_DISCONNECT_ALL)
    };
    return w;
}
class BgTasks {
    private ctx: common.UIAbilityContext | null = null;
    private running: boolean = false;
    private starting: boolean = false;
    private agentOpen: WantAgent | null = null;
    private agentKill: WantAgent | null = null;
    private slotReady: boolean = false;
    private notifAsked: boolean = false;
    /** 页面挂接 context（幂等；仅 UIAbilityContext 可用于长驻任务） */
    attach(ctx: common.Context): void {
        if (this.ctx !== null) {
            return;
        }
        this.ctx = ctx as common.UIAbilityContext;
    }
    isRunning(): boolean {
        return this.running;
    }
    private async ensureAgents(): Promise<void> {
        if (this.agentOpen !== null && this.agentKill !== null) {
            return;
        }
        const infoOpen: wantAgent.WantAgentInfo = {
            wants: [wantOpen()],
            actionType: wantAgent.OperationType.START_ABILITY,
            requestCode: 4101,
            actionFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG]
        };
        const infoKill: wantAgent.WantAgentInfo = {
            wants: [wantKill()],
            actionType: wantAgent.OperationType.START_ABILITY,
            requestCode: 4102,
            actionFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG]
        };
        this.agentOpen = await wantAgent.getWantAgent(infoOpen);
        this.agentKill = await wantAgent.getWantAgent(infoKill);
    }
    private async ensureSlot(): Promise<void> {
        if (this.slotReady) {
            return;
        }
        try {
            // 服务类通道：常驻横幅、静默不打扰（RDP 会话场景无需提示音）
            await notificationManager.addSlot(notificationManager.SlotType.SERVICE_INFORMATION);
        }
        catch (e) {
            hilog.warn(0, TAG, 'addSlot failed: %{public}s', (e as Error).message);
        }
        this.slotReady = true;
    }
    /** 首次发通知前请求授权（用户拒绝也不阻塞会话，仅无横幅） */
    private async ensureNotifPerm(): Promise<void> {
        if (this.notifAsked || this.ctx === null) {
            return;
        }
        this.notifAsked = true;
        try {
            const enabled = await notificationManager.isNotificationEnabled();
            if (!enabled) {
                await notificationManager.requestEnableNotification(this.ctx);
            }
        }
        catch (e) {
            hilog.warn(0, TAG, 'requestEnableNotification failed: %{public}s', (e as Error).message);
        }
    }
    /** 发布/刷新常驻通知（标题=会话名，正文=连接数 + 时长） */
    async publish(title: string, text: string): Promise<void> {
        if (this.ctx === null) {
            return;
        }
        await this.ensureAgents();
        await this.ensureSlot();
        await this.ensureNotifPerm();
        if (this.agentOpen === null) {
            return;
        }
        const basic: notificationManager.NotificationBasicContent = {
            title: title,
            text: text,
            additionalText: 'EasyRDP'
        };
        const content: notificationManager.NotificationContent = {
            notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
            normal: basic
        };
        const buttons: notificationManager.NotificationActionButton[] = [];
        if (this.agentOpen !== null) {
            buttons.push({ title: t('mob.session.resume'), wantAgent: this.agentOpen });
        }
        if (this.agentKill !== null) {
            buttons.push({ title: t('mob.session.disconnectAll'), wantAgent: this.agentKill });
        }
        const req: notificationManager.NotificationRequest = {
            id: NOTIF_ID,
            content: content,
            notificationSlotType: notificationManager.SlotType.SERVICE_INFORMATION,
            isOngoing: true,
            isUnremovable: false,
            groupName: 'easyrdp.sessions',
            wantAgent: this.agentOpen,
            actionButtons: buttons
        };
        try {
            await notificationManager.publish(req);
        }
        catch (e) {
            const be = e as BusinessError;
            hilog.warn(0, TAG, 'publish notification failed code=%{public}d: %{public}s', be.code, be.message);
        }
    }
    /** 申请长驻任务（幂等；后台切出后会话继续跑） */
    async startLongTask(): Promise<void> {
        if (this.ctx === null || this.running || this.starting) {
            return;
        }
        this.starting = true;
        try {
            await this.ensureAgents();
            if (this.agentOpen === null) {
                return;
            }
            await backgroundTaskManager.startBackgroundRunning(this.ctx, backgroundTaskManager.BackgroundMode.DATA_TRANSFER, this.agentOpen);
            this.running = true;
            hilog.info(0, TAG, 'long-running task started (DATA_TRANSFER)');
        }
        catch (e) {
            const be = e as BusinessError;
            hilog.error(0, TAG, 'startBackgroundRunning failed code=%{public}d: %{public}s', be.code, be.message);
        }
        finally {
            this.starting = false;
        }
    }
    /** 撤销长驻任务 + 撤通知（全部断开 / 应用退出） */
    async stop(): Promise<void> {
        if (this.ctx !== null) {
            try {
                await notificationManager.cancel(NOTIF_ID);
            }
            catch (e) {
                // 通知本就不存在时忽略
            }
            if (this.running) {
                try {
                    await backgroundTaskManager.stopBackgroundRunning(this.ctx);
                    hilog.info(0, TAG, 'long-running task stopped');
                }
                catch (e) {
                    const be = e as BusinessError;
                    hilog.warn(0, TAG, 'stopBackgroundRunning failed code=%{public}d: %{public}s', be.code, be.message);
                }
            }
        }
        this.running = false;
    }
}
/** 全局单例（与 Rt 同层：会话生命周期直接驱动） */
export const BgTask: BgTasks = new BgTasks();
/** 秒 → m:ss（语言无关，无需 i18n） */
export function durText(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
}
