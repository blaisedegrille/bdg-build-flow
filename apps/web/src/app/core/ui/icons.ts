import { inject, provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import accountCircle from '@material-symbols/svg-400/outlined/account_circle.svg';
import add from '@material-symbols/svg-400/outlined/add.svg';
import arrowBack from '@material-symbols/svg-400/outlined/arrow_back.svg';
import badge from '@material-symbols/svg-400/outlined/badge.svg';
import block from '@material-symbols/svg-400/outlined/block.svg';
import brightnessAuto from '@material-symbols/svg-400/outlined/brightness_auto.svg';
import check from '@material-symbols/svg-400/outlined/check.svg';
import close from '@material-symbols/svg-400/outlined/close.svg';
import contentCopy from '@material-symbols/svg-400/outlined/content_copy.svg';
import darkMode from '@material-symbols/svg-400/outlined/dark_mode.svg';
import dashboard from '@material-symbols/svg-400/outlined/dashboard.svg';
import devices from '@material-symbols/svg-400/outlined/devices.svg';
import edit from '@material-symbols/svg-400/outlined/edit.svg';
import lightMode from '@material-symbols/svg-400/outlined/light_mode.svg';
import link from '@material-symbols/svg-400/outlined/link.svg';
import lock from '@material-symbols/svg-400/outlined/lock.svg';
import logout from '@material-symbols/svg-400/outlined/logout.svg';
import manageAccounts from '@material-symbols/svg-400/outlined/manage_accounts.svg';
import menu from '@material-symbols/svg-400/outlined/menu.svg';
import moreVert from '@material-symbols/svg-400/outlined/more_vert.svg';
import password from '@material-symbols/svg-400/outlined/password.svg';
import personAdd from '@material-symbols/svg-400/outlined/person_add.svg';
import refresh from '@material-symbols/svg-400/outlined/refresh.svg';
import search from '@material-symbols/svg-400/outlined/search.svg';
import settings from '@material-symbols/svg-400/outlined/settings.svg';
import domain from '@material-symbols/svg-400/outlined/domain.svg';
import history from '@material-symbols/svg-400/outlined/history.svg';
import tune from '@material-symbols/svg-400/outlined/tune.svg';
import upload from '@material-symbols/svg-400/outlined/upload.svg';
import filterList from '@material-symbols/svg-400/outlined/filter_list.svg';
import groups from '@material-symbols/svg-400/outlined/groups.svg';
import construction from '@material-symbols/svg-400/outlined/construction.svg';
import taskAlt from '@material-symbols/svg-400/outlined/task_alt.svg';
import deleteIcon from '@material-symbols/svg-400/outlined/delete.svg';
import arrowUpward from '@material-symbols/svg-400/outlined/arrow_upward.svg';
import arrowDownward from '@material-symbols/svg-400/outlined/arrow_downward.svg';
import personRemove from '@material-symbols/svg-400/outlined/person_remove.svg';
import warning from '@material-symbols/svg-400/outlined/warning.svg';
import requestQuote from '@material-symbols/svg-400/outlined/request_quote.svg';
import localShipping from '@material-symbols/svg-400/outlined/local_shipping.svg';
import inventory2 from '@material-symbols/svg-400/outlined/inventory_2.svg';
import menuBook from '@material-symbols/svg-400/outlined/menu_book.svg';
import payments from '@material-symbols/svg-400/outlined/payments.svg';
import send from '@material-symbols/svg-400/outlined/send.svg';
import pictureAsPdf from '@material-symbols/svg-400/outlined/picture_as_pdf.svg';
import thumbUp from '@material-symbols/svg-400/outlined/thumb_up.svg';
import thumbDown from '@material-symbols/svg-400/outlined/thumb_down.svg';
import undo from '@material-symbols/svg-400/outlined/undo.svg';
import visibility from '@material-symbols/svg-400/outlined/visibility.svg';
import visibilityOff from '@material-symbols/svg-400/outlined/visibility_off.svg';
import calculate from '@material-symbols/svg-400/outlined/calculate.svg';
import warehouse from '@material-symbols/svg-400/outlined/warehouse.svg';
import input from '@material-symbols/svg-400/outlined/input.svg';
import output from '@material-symbols/svg-400/outlined/output.svg';
import swapHoriz from '@material-symbols/svg-400/outlined/swap_horiz.svg';
import bookmarkAdd from '@material-symbols/svg-400/outlined/bookmark_add.svg';
import receiptLong from '@material-symbols/svg-400/outlined/receipt_long.svg';
import build from '@material-symbols/svg-400/outlined/build.svg';
import handyman from '@material-symbols/svg-400/outlined/handyman.svg';
import tableView from '@material-symbols/svg-400/outlined/table_view.svg';
import archive from '@material-symbols/svg-400/outlined/archive.svg';
import assignment from '@material-symbols/svg-400/outlined/assignment.svg';
import factCheck from '@material-symbols/svg-400/outlined/fact_check.svg';
import chatBubble from '@material-symbols/svg-400/outlined/chat_bubble.svg';
import checklist from '@material-symbols/svg-400/outlined/checklist.svg';
import event from '@material-symbols/svg-400/outlined/event.svg';
import folder from '@material-symbols/svg-400/outlined/folder.svg';
import image from '@material-symbols/svg-400/outlined/image.svg';
import table from '@material-symbols/svg-400/outlined/table.svg';
import description from '@material-symbols/svg-400/outlined/description.svg';
import download from '@material-symbols/svg-400/outlined/download.svg';
import uploadFile from '@material-symbols/svg-400/outlined/upload_file.svg';
import notifications from '@material-symbols/svg-400/outlined/notifications.svg';
import doneAll from '@material-symbols/svg-400/outlined/done_all.svg';
import comment from '@material-symbols/svg-400/outlined/comment.svg';
import barChart from '@material-symbols/svg-400/outlined/bar_chart.svg';
import cloudOff from '@material-symbols/svg-400/outlined/cloud_off.svg';
import cloudUpload from '@material-symbols/svg-400/outlined/cloud_upload.svg';
import cloudDone from '@material-symbols/svg-400/outlined/cloud_done.svg';
import syncIcon from '@material-symbols/svg-400/outlined/sync.svg';
import calendarMonth from '@material-symbols/svg-400/outlined/calendar_month.svg';
import chevronLeft from '@material-symbols/svg-400/outlined/chevron_left.svg';
import chevronRight from '@material-symbols/svg-400/outlined/chevron_right.svg';
import requestPage from '@material-symbols/svg-400/outlined/request_page.svg';
import receipt from '@material-symbols/svg-400/outlined/receipt.svg';

/**
 * The icons the app uses, bundled as inline SVG (Material Symbols, Apache-2.0). Only these
 * are shipped, instead of a multi-megabyte icon font: site workers use phones on mobile data.
 * Use as `<mat-icon svgIcon="menu" />`. Add new icons here.
 */
export const ICONS = {
  account_circle: accountCircle,
  add,
  arrow_back: arrowBack,
  badge,
  block,
  brightness_auto: brightnessAuto,
  check,
  close,
  content_copy: contentCopy,
  dark_mode: darkMode,
  dashboard,
  devices,
  edit,
  light_mode: lightMode,
  link,
  lock,
  logout,
  manage_accounts: manageAccounts,
  menu,
  more_vert: moreVert,
  password,
  person_add: personAdd,
  refresh,
  search,
  settings,
  domain,
  history,
  tune,
  upload,
  filter_list: filterList,
  groups,
  construction,
  task_alt: taskAlt,
  delete: deleteIcon,
  arrow_upward: arrowUpward,
  arrow_downward: arrowDownward,
  person_remove: personRemove,
  warning,
  request_quote: requestQuote,
  local_shipping: localShipping,
  inventory_2: inventory2,
  menu_book: menuBook,
  payments,
  send,
  picture_as_pdf: pictureAsPdf,
  thumb_up: thumbUp,
  thumb_down: thumbDown,
  undo,
  visibility,
  visibility_off: visibilityOff,
  calculate,
  warehouse,
  input,
  output,
  swap_horiz: swapHoriz,
  bookmark_add: bookmarkAdd,
  receipt_long: receiptLong,
  build,
  handyman,
  table_view: tableView,
  archive,
  assignment,
  fact_check: factCheck,
  request_page: requestPage,
  calendar_month: calendarMonth,
  cloud_off: cloudOff,
  cloud_upload: cloudUpload,
  cloud_done: cloudDone,
  sync: syncIcon,
  bar_chart: barChart,
  notifications,
  done_all: doneAll,
  comment,
  folder,
  image,
  table,
  description,
  download,
  upload_file: uploadFile,
  chat_bubble: chatBubble,
  checklist,
  event,
  chevron_left: chevronLeft,
  chevron_right: chevronRight,
  receipt,
} as const;

export type IconName = keyof typeof ICONS;

export function provideIcons(): EnvironmentProviders {
  return provideAppInitializer(() => {
    const registry = inject(MatIconRegistry);
    const sanitizer = inject(DomSanitizer);
    for (const [name, svg] of Object.entries(ICONS)) {
      // Trusted: build-time constants from the icon package, never user input.
      registry.addSvgIconLiteral(name, sanitizer.bypassSecurityTrustHtml(svg));
    }
  });
}
