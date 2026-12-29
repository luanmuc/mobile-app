import { memo } from 'react'

import Button, { type BtnProps } from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export interface ButtonProps extends BtnProps {
  size?: number
}

export default memo(({ disabled, size = 14, onPress, children }: ButtonProps) => {
  const theme = useTheme()
  const buttonRadius = Number(theme['skin-button-radius'] ?? 4)
  const buttonBorderWidth = Number(theme['skin-button-border-width'] ?? 0)

  return (
    <Button
      style={{
        ...styles.button,
        borderRadius: buttonRadius,
        borderWidth: buttonBorderWidth,
        borderColor: theme['skin-button-border-color'] ?? 'transparent',
        backgroundColor: theme['c-button-background'],
      }}
      onPress={onPress}
      disabled={disabled}
    >
      <Text size={size} color={theme['c-button-font']}>{children}</Text>
    </Button>
  )
})

const styles = createStyle({
  button: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    marginRight: 10,
  },
})
