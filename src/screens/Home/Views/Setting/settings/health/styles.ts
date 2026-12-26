import { StyleSheet } from 'react-native'

export const styles = StyleSheet.create({
  digestBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    padding: 10,
    marginTop: 10,
    marginBottom: 8,
  },
  digestInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
  },
  desc: {
    marginTop: 10,
    marginBottom: 8,
  },
  diagnosticsBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    padding: 10,
    marginBottom: 8,
  },
  diagHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  diagStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 10,
  },
  diagStat: {
    minWidth: 64,
  },
  diagSection: {
    marginTop: 10,
    marginBottom: 2,
    fontWeight: 'bold',
  },
  btnRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  // 音源健康页 5 个按钮一行均分：去掉 Button 自带的 10dp 右外边距，靠 gap 控制间距
  btnRow5: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 8,
  },
  btnFlex: {
    flex: 1,
    alignItems: 'center',
    marginRight: 0,
    paddingLeft: 4,
    paddingRight: 4,
  },
  btnGap: {
    width: 12,
  },
  // v8.0：配置弹窗样式
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 20,
  },
  modalContent: {
    borderRadius: 10,
    padding: 16,
    maxHeight: '80%',
    width: '100%',
  },
  modalTitle: {
    marginBottom: 12,
    fontWeight: 'bold',
  },
  modalScroll: {
    marginBottom: 12,
  },
  configRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  // v8.11.7：配置块（名称 + 说明 + 输入行 + 预设）
  configBlock: {
    marginBottom: 14,
  },
  configDesc: {
    marginTop: 2,
    lineHeight: 15,
  },
  configInputLine: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  configSection: {
    marginTop: 6,
    marginBottom: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ddd',
  },
  configSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  configSwitchText: {
    flex: 1,
    marginRight: 10,
  },
  configLabel: {
    flex: 1,
    marginRight: 8,
  },
  configInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
  },
  // v8.0：配置输入行（输入框 + 单位）
  configInputRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  configUnit: {
    marginLeft: 6,
    width: 36,
  },
  // v8.0：预设按钮行
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
    marginLeft: 'auto',
    flex: 2,
  },
  presetBtn: {
    marginLeft: 0,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  summary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginBottom: 4,
  },
  summaryItems: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tableWrap: {
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headRow: {
    paddingVertical: 5,
    borderRadius: 4,
  },
  colName: {
    flex: 1,
    minWidth: 0,
    paddingRight: 4,
  },
  colSmall: {
    width: 58,
    alignItems: 'center',
  },
  qualityMatrix: {
    paddingLeft: 8,
    paddingRight: 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  qualityMatrixRows: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  qualityMatrixCell: {
    minWidth: 132,
  },
  stateChip: {
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
})
